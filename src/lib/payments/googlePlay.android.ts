// Android: Google Play Billing via expo-iap. Coins are credited only after the server verifies the
// purchase token (edge function verify-purchase). The purchase is consumed only after that succeeds, so a
// purchase that was paid but not yet credited (app killed, network lost) is restored on the next Wallet open.
import {
  fetchProducts, finishTransaction, getAvailablePurchases, initConnection, purchaseErrorListener, purchaseUpdatedListener, requestPurchase,
} from 'expo-iap';
import { installInfo } from '../../../modules/live-audio';
import { reportStore, type StoreFacts } from './storeReport';
import type { GooglePlayVerify, PurchaseOutcome, StoreCheck } from './types';

export const googlePlaySupported = true;

type IapPurchase = Parameters<Parameters<typeof purchaseUpdatedListener>[0]>[0];
const COIN_SKU = /^coins_\d+_01$/;

const why = (e: unknown) => {
  const x = e as { code?: string; message?: string; responseCode?: number; debugMessage?: string } | null;
  return [x?.code, x?.responseCode != null ? `response ${x.responseCode}` : '', x?.message, x?.debugMessage].filter(Boolean).join(' · ') || String(e);
};
let connection: Promise<boolean> | null = null;
let connectError = '';
const connect = () => {
  connection ??= Promise.resolve(initConnection()).then((ok) => { connectError = ok ? '' : 'Google Play answered "no"'; if (!ok) connection = null; return !!ok; })
    .catch((e: unknown) => { connection = null; connectError = why(e); return false; });
  return connection;
};

/** The library also returns a placeholder for every product Google does NOT sell here, with the reason in its status. */
type Listed = { id: string; productStatusAndroid?: string | null };
const statusOf = (x: Listed) => x.productStatusAndroid ?? 'ok';
const listProducts = async (skus: string[]) => ((await fetchProducts({ skus, type: 'in-app' })) ?? []) as unknown as Listed[];

/** Asks Google Play about this phone and these products. Nothing is bought and no order is created. */
export async function checkGooglePlay(skus: string[]): Promise<StoreCheck> {
  const f: StoreFacts = { install: installInfo(), connected: await connect(), connectError, wanted: skus, found: [], reasons: [], queryError: '' };
  if (f.connected) {
    try {
      const list = await listProducts(skus);
      f.found = list.filter((x) => statusOf(x) === 'ok').map((x) => x.id);
      f.reasons = [...new Set(list.map(statusOf).filter((x) => x !== 'ok'))];
    } catch (e) { f.queryError = why(e); }
  }
  return reportStore(f);
}

/** The order id travels with the purchase as Google's obfuscated profile id. */
const orderOf = (p: IapPurchase, fallback = '') => ('obfuscatedProfileIdAndroid' in p && p.obfuscatedProfileIdAndroid) || fallback;

async function verifyAndFinish(p: IapPurchase, orderId: string, verify: GooglePlayVerify): Promise<PurchaseOutcome> {
  const out = await verify({ productId: p.productId, purchaseToken: p.purchaseToken ?? '', orderId });
  if (out.status === 'paid') await Promise.resolve(finishTransaction({ purchase: p, isConsumable: true })).catch(() => undefined);
  return out;
}

/** Verifies purchases that Google still lists as owned (paid but never credited/consumed). Returns the newly credited coins. */
export async function restoreGooglePlayPurchases(verify: GooglePlayVerify): Promise<number> {
  if (!(await connect())) return 0;
  const owned = await Promise.resolve(getAvailablePurchases()).catch(() => []);
  let credited = 0;
  for (const p of owned ?? []) {
    const orderId = orderOf(p);
    if (!COIN_SKU.test(p.productId) || p.purchaseState === 'pending' || !p.purchaseToken || !orderId) continue;
    const out = await verifyAndFinish(p, orderId, verify).catch(() => null);
    if (out?.status === 'paid' && !out.duplicate) credited += out.coins;
  }
  return credited;
}

export async function buyWithGooglePlay(productId: string, orderId: string, verify: GooglePlayVerify): Promise<PurchaseOutcome> {
  if (!(await connect())) return { status: 'failed', message: 'Google Play is not available on this phone', detail: connectError };
  return new Promise<PurchaseOutcome>((resolve) => {
    let done = false;
    const finish = (o: PurchaseOutcome) => {
      if (done) return;
      done = true; updated.remove(); failed.remove(); resolve(o);
    };
    const updated = purchaseUpdatedListener((p) => {
      if (p.productId !== productId) return;
      if (p.purchaseState === 'pending') {
        finish({ status: 'pending', message: 'Payment is pending in Google Play. Coins are added automatically when it completes.' });
        return;
      }
      void verifyAndFinish(p, orderOf(p, orderId), verify)
        .then(finish)
        .catch((e: unknown) => finish({ status: 'failed', message: 'Payment is not confirmed yet. Open the Wallet again in a minute.', detail: why(e) }));
    });
    const failed = purchaseErrorListener((e) => {
      const code = String(e.code);
      if (code === 'user-cancelled') return finish({ status: 'cancelled' });
      if (code === 'already-owned') {
        // An earlier payment of this pack was never credited: restore it now instead of blocking the user.
        void restoreGooglePlayPurchases(verify).then((coins) => finish(coins > 0
          ? { status: 'paid', coins }
          : { status: 'failed', message: 'Google Play still has an unfinished purchase of this pack. Reopen the Wallet in a minute to restore it.' }));
        return;
      }
      finish({ status: 'failed', message: code === 'network-error' || code === 'service-timeout' ? 'No connection to Google Play. Try again.' : 'Google Play could not complete the payment.', detail: why(e) });
    });
    void listProducts([productId])
      .then((list) => {
        if (!list.some((x) => x.id === productId && statusOf(x) === 'ok')) {
          finish({ status: 'failed', message: 'This pack is not available in Google Play right now.', detail: `Google Play does not sell "${productId}" to this app (${list.map(statusOf).join(', ') || 'no answer'})` });
          return undefined;
        }
        return requestPurchase({ request: { google: { skus: [productId], obfuscatedProfileId: orderId } }, type: 'in-app' });
      })
      .catch((e: unknown) => finish({ status: 'failed', message: 'Google Play could not open the payment.', detail: why(e) }));
  });
}
