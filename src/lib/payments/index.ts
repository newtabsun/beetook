// Coin purchase providers. The client only creates a pending order and starts the provider flow;
// coins are credited by edge functions after they verify the payment with Google / Chapa / BSC.
import { Linking, Platform } from 'react-native';
import { supabase } from '../supabase';
import { buyWithGooglePlay, googlePlaySupported } from './googlePlay';
import type { PaymentProviderId, PaymentStatusMap, PurchaseOrder, PurchaseOutcome, UsdtInstructions } from './types';

export type { PaymentProviderId, PaymentStatusMap, PurchaseOrder, PurchaseOutcome, UsdtInstructions } from './types';

const P = 'app_9e1318caf6_';

export interface PaymentProvider {
  id: PaymentProviderId;
  label: string;
  detail: string;
  /** Platform support (Google Play is Android-only). Server readiness is reported separately. */
  supported: boolean;
}

export const PROVIDERS: Record<PaymentProviderId, PaymentProvider> = {
  google_play: { id: 'google_play', label: 'Google Play', detail: 'Pay with your Google Play account', supported: googlePlaySupported },
  chapa: { id: 'chapa', label: 'Chapa', detail: 'telebirr, CBE Birr, M-Pesa, cards and more', supported: true },
  usdt_bep20: { id: 'usdt_bep20', label: 'USDT (BEP20)', detail: 'BNB Smart Chain only', supported: true },
};

/** Android app: Google Play Billing only. Web: Google Play (Android app) + Chapa + USDT BEP20. */
export function providersForPlatform(): PaymentProvider[] {
  return Platform.OS === 'android'
    ? [PROVIDERS.google_play]
    : [PROVIDERS.google_play, PROVIDERS.chapa, PROVIDERS.usdt_bep20];
}

type FnResult = { status: string; message?: string; missing?: string[]; coins?: number; checkout_url?: string } & Record<string, unknown>;

const NOT_DEPLOYED: FnResult = {
  status: 'not_configured', message: 'The payment service is not deployed yet', missing: ['edge function verify-purchase'],
};

async function callFn(slug: string, body: Record<string, unknown>): Promise<FnResult> {
  const { data, error } = await supabase.functions.invoke(slug, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const detail = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) as FnResult | null : null;
    if (detail?.status) return detail;
    // Function missing (404) or unreachable: report it honestly instead of failing silently.
    if (!ctx || ctx.status === 404) return NOT_DEPLOYED;
    throw new Error(error.message);
  }
  return data as FnResult;
}

function toOutcome(r: FnResult): PurchaseOutcome {
  if (r.status === 'paid') return { status: 'paid', coins: Number(r.coins) || 0 };
  if (r.status === 'pending') return { status: 'pending', message: r.message ?? 'Payment not confirmed yet' };
  if (r.status === 'not_configured') return { status: 'not_configured', message: r.message ?? 'This payment method is not configured yet', missing: r.missing };
  return { status: 'failed', message: r.message ?? 'Payment could not be verified' };
}

const offMap = (missing: string[]): PaymentStatusMap => {
  const r = { mode: 'off' as const, ready: false, missing };
  return { google_play: r, chapa: r, usdt_bep20: r };
};

/** Readiness per provider. When the payment service cannot be reached, every provider reports "not configured". */
export async function paymentStatus(): Promise<PaymentStatusMap> {
  try {
    const r = await callFn('verify-purchase', { action: 'status' });
    return (r.providers as PaymentStatusMap | undefined) ?? offMap(r.missing ?? ['edge function verify-purchase']);
  } catch { return offMap(['edge function verify-purchase']); }
}

/** Pack order (`productId`) or custom order (`productId = 'custom'` + `amount` in ETB / USDT). */
export async function createOrder(provider: PaymentProviderId, productId: string, key: string, amount?: number): Promise<PurchaseOrder> {
  const { data, error } = await supabase.rpc(`${P}purchase_create`, {
    p_provider: provider, p_product_id: productId, p_idempotency: key, p_amount: amount ?? null,
  });
  if (error) throw new Error(error.message);
  return data as PurchaseOrder;
}

/** Google Play sells only configured SKUs, so a custom ETB amount is split server-side into configured packs. */
export async function googlePlayPlan(etb: number): Promise<{ parts: string[]; amount: number; coins: number }> {
  const { data, error } = await supabase.rpc(`${P}purchase_gp_plan`, { p_etb: etb });
  if (error) throw new Error(error.message);
  return data as { parts: string[]; amount: number; coins: number };
}

/** Buys each planned pack in turn; stops at the first purchase that is not completed. */
export async function buyGooglePlayCustom(etb: number, key: () => string): Promise<PurchaseOutcome & { credited?: number }> {
  const plan = await googlePlayPlan(etb);
  let credited = 0;
  for (const sku of plan.parts) {
    const order = await createOrder('google_play', sku, key());
    const out = await buyGooglePlay(sku, order.id);
    if (out.status !== 'paid') return { ...out, credited };
    credited += out.coins;
  }
  return { status: 'paid', coins: credited };
}

export async function myOrders(): Promise<PurchaseOrder[]> {
  const { data, error } = await supabase.from(`${P}purchase_orders`)
    .select('id,provider,product_id,coins,amount,currency,status,created_at').order('created_at', { ascending: false }).limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as PurchaseOrder[];
}

export function buyGooglePlay(productId: string, orderId: string): Promise<PurchaseOutcome> {
  return buyWithGooglePlay(productId, orderId, async (purchaseToken, order) =>
    toOutcome(await callFn('verify-purchase', { action: 'google_play_verify', orderId: order, productId, purchaseToken })));
}

/** Opens Chapa checkout. Coins arrive via the Chapa webhook or the "Check payment" verification. */
export async function startChapa(orderId: string): Promise<PurchaseOutcome> {
  const returnUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? `${window.location.origin}/?wallet=chapa&order=${orderId}` : undefined;
  const r = await callFn('verify-purchase', { action: 'chapa_init', orderId, returnUrl });
  if (r.status === 'checkout' && r.checkout_url) {
    await Linking.openURL(r.checkout_url);
    return { status: 'pending', message: 'Complete the payment in Chapa, then tap "Check payment".' };
  }
  return toOutcome(r);
}

export async function checkOrder(order: PurchaseOrder, txHash?: string): Promise<PurchaseOutcome> {
  if (order.provider === 'chapa') return toOutcome(await callFn('verify-purchase', { action: 'chapa_verify', orderId: order.id }));
  if (order.provider === 'usdt_bep20') return toOutcome(await callFn('verify-purchase', { action: 'usdt_verify', orderId: order.id, txHash }));
  return { status: 'pending', message: 'Google Play purchases are confirmed automatically in the Android app.' };
}

export async function usdtInstructions(orderId: string): Promise<UsdtInstructions | PurchaseOutcome> {
  const r = await callFn('verify-purchase', { action: 'usdt_prepare', orderId });
  if (r.status === 'ready') return { address: String(r.address), network: 'BEP20', amount: String(r.amount), contract: String(r.contract) };
  return toOutcome(r);
}
