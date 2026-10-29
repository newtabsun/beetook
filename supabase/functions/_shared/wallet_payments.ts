// Bee Took wallet payments — one shared source for the four edge functions:
//   verify-purchase  (status, Google Play verify, Chapa init/verify)
//   chapa-webhook    (Chapa callback, signature-checked, then re-verified with the Chapa API)
//   usdt-verify      (USDT BEP20 transfer verification on BNB Smart Chain)
//   payout           (redeem payouts: admin review + provider adapters + provider callback)
// Coins are only ever credited by the SQL function purchase_settle (service role), which is idempotent.
// Every provider has a mode flag: off (default) | sandbox | live. A provider that is off or missing a
// key answers { status: 'not_configured', missing: [...] } — never a fake success.
import { createClient } from 'npm:@supabase/supabase-js@2';

const P = 'app_9e1318caf6_';
type Mode = 'off' | 'sandbox' | 'live';
type Json = Record<string, unknown>;

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const modeOf = (k: string): Mode => {
  const v = env(k).toLowerCase();
  return v === 'live' || v === 'sandbox' ? v : 'off';
};

/** Single registry of every secret / flag the wallet integrations need (see docs/wallet-integration.md). */
export const SECRETS = {
  google_play: { flag: 'PAYMENTS_GOOGLE_PLAY_MODE', required: ['GOOGLE_PLAY_SERVICE_ACCOUNT'], optional: ['GOOGLE_PLAY_PACKAGE_NAME', 'GOOGLE_PLAY_RTDN_SECRET'] },
  chapa: { flag: 'PAYMENTS_CHAPA_MODE', required: ['CHAPA_SECRET_KEY', 'CHAPA_WEBHOOK_SECRET'], optional: [] as string[] },
  usdt_bep20: { flag: 'PAYMENTS_USDT_MODE', required: ['BSC_RPC_URL', 'USDT_RECEIVER_ADDRESS'], optional: ['USDT_BEP20_CONTRACT', 'USDT_MIN_CONFIRMATIONS'] },
  payout: {
    flag: 'PAYOUT_MODE', // off | manual | live
    perMethod: {
      telebirr: ['TELEBIRR_PAYOUT_URL', 'TELEBIRR_PAYOUT_KEY'],
      cbe: ['CBE_PAYOUT_URL', 'CBE_PAYOUT_KEY'],
      boa: ['BOA_PAYOUT_URL', 'BOA_PAYOUT_KEY'],
      usdt_bep20: ['USDT_PAYOUT_URL', 'USDT_PAYOUT_KEY'],
    } as Record<string, string[]>,
    webhook: 'PAYOUT_WEBHOOK_SECRET',
  },
} as const;

type ProviderId = 'google_play' | 'chapa' | 'usdt_bep20';

function readiness(id: ProviderId) {
  const s = SECRETS[id] as { flag: string; required: readonly string[] };
  const mode = modeOf(s.flag);
  const missing: string[] = s.required.filter((k) => !env(k));
  if (id === 'usdt_bep20' && mode === 'sandbox' && !env('USDT_BEP20_CONTRACT')) missing.push('USDT_BEP20_CONTRACT');
  if (mode === 'off') missing.unshift(s.flag);
  return { mode, ready: mode !== 'off' && missing.length === 0, missing };
}

const notConfigured = (id: ProviderId) => {
  const r = readiness(id);
  return { status: 'not_configured', message: `${id} payments are not configured yet`, missing: r.missing };
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, chapa-signature, x-chapa-signature, x-payout-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

async function currentUser(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await admin().auth.getUser(token);
  return data.user ?? null;
}

type Order = { id: string; user_id: string; provider: ProviderId; product_id: string; coins: number; amount: number; currency: string; status: string; created_at: string };

async function loadOrder(orderId: string, userId?: string): Promise<Order | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId ?? '')) return null;
  const { data } = await admin().from(`${P}purchase_orders`).select('*').eq('id', orderId).maybeSingle();
  if (!data || (userId && data.user_id !== userId)) return null;
  return data as Order;
}

async function settle(order: Order, externalId: string, payload: Json) {
  const { data, error } = await admin().rpc(`${P}purchase_settle`, { p_order: order.id, p_external_id: externalId, p_payload: payload });
  if (error) return { status: 'failed', message: error.message };
  return { status: 'paid', coins: Number((data as Json)?.coins ?? order.coins), duplicate: !!(data as Json)?.duplicate };
}

async function fail(order: Order, reason: string) {
  await admin().rpc(`${P}purchase_fail`, { p_order: order.id, p_reason: reason });
  return { status: 'failed', message: reason };
}

// ---------------- crypto helpers ----------------
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const utf8 = (s: string) => new TextEncoder().encode(s);

async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------------- PaymentProvider: Google Play ----------------
async function googleAccessToken(): Promise<string> {
  const sa = JSON.parse(env('GOOGLE_PLAY_SERVICE_ACCOUNT')) as { client_email: string; private_key: string };
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(utf8(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = b64url(utf8(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, utf8(`${head}.${claims}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }),
  });
  const j = await res.json() as { access_token?: string; error_description?: string };
  if (!j.access_token) throw new Error(`Google auth failed: ${j.error_description ?? res.status}`);
  return j.access_token;
}

const GP_API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const gpPackage = () => env('GOOGLE_PLAY_PACKAGE_NAME') || 'com.beetook.app';
let gpTokenCache: { token: string; exp: number } | null = null;
async function gpToken() {
  if (!gpTokenCache || gpTokenCache.exp < Date.now() + 60_000) gpTokenCache = { token: await googleAccessToken(), exp: Date.now() + 3_000_000 };
  return gpTokenCache.token;
}
const gpFetch = async (path: string, init: RequestInit = {}) =>
  fetch(`${GP_API}/${gpPackage()}/${path}`, { ...init, headers: { Authorization: `Bearer ${await gpToken()}` } });

type GpProduct = {
  purchaseState?: number; purchaseType?: number; quantity?: number; obfuscatedExternalProfileId?: string; orderId?: string;
};

async function gpProduct(sku: string, token: string): Promise<{ ok: true; p: GpProduct } | { ok: false; status: number }> {
  const res = await gpFetch(`purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}`);
  return res.ok ? { ok: true, p: await res.json() as GpProduct } : { ok: false, status: res.status };
}

/** Consumes the purchase on Google's side so the same SKU can be bought again. Best effort; Google refunds unconsumed purchases after 3 days. */
async function gpConsume(sku: string, token: string) {
  await gpFetch(`purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}:consume`, { method: 'POST' }).catch(() => undefined);
}

/** Single place that turns a Google Play purchase token into coins. Used by the app (verify) and by Google's server notifications. */
async function gpCheckAndSettle(order: Order, token: string, mode: Mode) {
  const res = await gpProduct(order.product_id, token);
  if (!res.ok) return { status: 'failed', message: `Google Play rejected the purchase (${res.status})` };
  const p = res.p;
  if (p.obfuscatedExternalProfileId && p.obfuscatedExternalProfileId !== order.id) return { status: 'failed', message: 'Purchase belongs to another order' };
  if (p.purchaseState === 2) return { status: 'pending', message: 'Payment is still pending in Google Play' };
  if (p.purchaseState !== 0) return fail(order, 'Google Play purchase was cancelled');
  if (p.purchaseType === 0 && mode === 'live') return { status: 'failed', message: 'Test purchases are not accepted in live mode' };
  if ((p.quantity ?? 1) !== 1) return { status: 'failed', message: 'Only single-quantity purchases are supported' };
  const out = await settle(order, token, { orderId: p.orderId, purchaseType: p.purchaseType ?? null });
  if (out.status === 'paid') await gpConsume(order.product_id, token);
  return out;
}

async function googlePlayVerify(userId: string, body: Json) {
  const r = readiness('google_play');
  if (!r.ready) return notConfigured('google_play');
  const order = await loadOrder(String(body.orderId), userId);
  if (!order || order.provider !== 'google_play') return { status: 'failed', message: 'Order not found' };
  const token = String(body.purchaseToken ?? '');
  if (order.status === 'paid') {
    // Already credited: make sure Google also has it consumed (covers an app that died after crediting).
    const { data } = await admin().from(`${P}purchase_orders`).select('external_id').eq('id', order.id).maybeSingle();
    if (token && data?.external_id === token) await gpConsume(order.product_id, token);
    return { status: 'paid', coins: order.coins, duplicate: true };
  }
  if (order.status === 'refunded') return { status: 'failed', message: 'This purchase was refunded' };
  if (!token || String(body.productId) !== order.product_id) return { status: 'failed', message: 'Purchase does not match this order' };
  return gpCheckAndSettle(order, token, r.mode);
}

async function orderByToken(token: string): Promise<Order | null> {
  const { data } = await admin().from(`${P}purchase_orders`).select('*').eq('provider', 'google_play').eq('external_id', token).maybeSingle();
  return (data as Order | null) ?? null;
}

async function voidByToken(token: string, reason: string) {
  const order = await orderByToken(token);
  if (!order) return { status: 'ignored' };
  const { data, error } = await admin().rpc(`${P}purchase_void`, { p_order: order.id, p_reason: reason });
  if (error) throw new Error(error.message);
  return data as Json;
}

/** Google Play real-time developer notifications (Pub/Sub push). Credits even if the app died, and claws back refunds. */
async function googlePlayRtdn(req: Request) {
  const secret = env('GOOGLE_PLAY_RTDN_SECRET');
  if (!secret || !safeEqual(new URL(req.url).searchParams.get('key') ?? '', secret)) return reply({ status: 'failed', message: 'Unauthorized' }, 401);
  const r = readiness('google_play');
  if (!r.ready) return reply(notConfigured('google_play'), 503);
  const envelope = await req.json().catch(() => ({})) as { message?: { data?: string } };
  const note = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(envelope.message?.data ?? ''), (c) => c.charCodeAt(0))) || '{}') as {
    packageName?: string;
    oneTimeProductNotification?: { notificationType?: number; purchaseToken?: string; sku?: string };
    voidedPurchaseNotification?: { purchaseToken?: string; productType?: number };
  };
  if (note.packageName && note.packageName !== gpPackage()) return reply({ status: 'ignored' });

  const voided = note.voidedPurchaseNotification;
  if (voided?.purchaseToken) {
    // productType: 1 = subscription, 2 = one-time product (our coin packs). Subscriptions are not sold here.
    return reply(voided.productType === 2 || voided.productType === undefined ? await voidByToken(voided.purchaseToken, 'Voided by Google Play') : { status: 'ignored' });
  }
  const one = note.oneTimeProductNotification;
  if (!one?.purchaseToken || !one.sku) return reply({ status: 'ignored' });
  const res = await gpProduct(one.sku, one.purchaseToken);
  if (!res.ok) return reply({ status: 'ignored', message: `lookup ${res.status}` });
  const order = await loadOrder(res.p.obfuscatedExternalProfileId ?? '');
  if (!order || order.provider !== 'google_play') return reply({ status: 'ignored' });
  if (one.notificationType === 2) return reply(await fail(order, 'Google Play pending purchase was cancelled'));
  if (one.notificationType === 1) return reply(await gpCheckAndSettle(order, one.purchaseToken, r.mode));
  return reply({ status: 'ignored' });
}

/** Fallback to RTDN: pulls Google's voided purchases and claws back the matching paid orders. Admin user or x-cron-secret. */
async function googlePlaySyncVoided(req: Request) {
  const secret = env('GOOGLE_PLAY_RTDN_SECRET');
  const user = await currentUser(req);
  const byCron = !!secret && safeEqual(req.headers.get('x-cron-secret') ?? '', secret);
  if (!byCron && !(user && await isAdmin(user.id))) return { status: 'failed', message: 'Admins only' };
  if (!readiness('google_play').ready) return notConfigured('google_play');
  const res = await gpFetch('purchases/voidedpurchases?type=0&maxResults=100');
  if (!res.ok) return { status: 'failed', message: `Google Play ${res.status}` };
  const j = await res.json() as { voidedPurchases?: { purchaseToken: string }[] };
  const results: Json[] = [];
  for (const v of j.voidedPurchases ?? []) results.push(await voidByToken(v.purchaseToken, 'Voided by Google Play (sync)'));
  return { status: 'ok', checked: results.length, refunded: results.filter((x) => x.status === 'refunded' && !x.duplicate).length };
}

// ---------------- PaymentProvider: Chapa ----------------
const CHAPA = 'https://api.chapa.co/v1';
function chapaKeyProblem(mode: Mode) {
  const test = /_TEST/i.test(env('CHAPA_SECRET_KEY'));
  if (mode === 'live' && test) return 'CHAPA_SECRET_KEY is a test key but PAYMENTS_CHAPA_MODE=live';
  if (mode === 'sandbox' && !test) return 'PAYMENTS_CHAPA_MODE=sandbox needs a Chapa test key (CHASECK_TEST-…)';
  return null;
}

async function chapaInit(userId: string, email: string | undefined, body: Json) {
  const r = readiness('chapa');
  if (!r.ready) return notConfigured('chapa');
  const problem = chapaKeyProblem(r.mode);
  if (problem) return { status: 'not_configured', message: problem, missing: [] };
  const order = await loadOrder(String(body.orderId), userId);
  if (!order || order.provider !== 'chapa') return { status: 'failed', message: 'Order not found' };
  if (order.status === 'paid') return { status: 'paid', coins: order.coins, duplicate: true };
  const res = await fetch(`${CHAPA}/transaction/initialize`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('CHAPA_SECRET_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: String(order.amount), currency: 'ETB', tx_ref: order.id, email,
      callback_url: env('CHAPA_CALLBACK_URL') || `${env('SUPABASE_URL')}/functions/v1/verify-purchase?fn=chapa-webhook`,
      return_url: typeof body.returnUrl === 'string' ? body.returnUrl : undefined,
      customization: { title: 'Bee Took coins', description: `${order.coins} coins` },
    }),
  });
  const j = await res.json().catch(() => ({})) as { status?: string; message?: string; data?: { checkout_url?: string } };
  if (j.status !== 'success' || !j.data?.checkout_url) return { status: 'failed', message: `Chapa: ${j.message ?? res.status}` };
  return { status: 'checkout', checkout_url: j.data.checkout_url };
}

async function chapaVerifyOrder(order: Order) {
  const r = readiness('chapa');
  if (!r.ready) return notConfigured('chapa');
  if (order.status === 'paid') return { status: 'paid', coins: order.coins, duplicate: true };
  const res = await fetch(`${CHAPA}/transaction/verify/${encodeURIComponent(order.id)}`, { headers: { Authorization: `Bearer ${env('CHAPA_SECRET_KEY')}` } });
  const j = await res.json().catch(() => ({})) as { data?: { status?: string; amount?: string | number; currency?: string; reference?: string } };
  const d = j.data;
  if (!d) return { status: 'pending', message: 'Payment not found yet in Chapa' };
  if (d.status === 'failed') return fail(order, 'Chapa payment failed');
  if (d.status !== 'success') return { status: 'pending', message: 'Payment not completed yet' };
  if (String(d.currency).toUpperCase() !== 'ETB' || Number(d.amount) + 1e-9 < Number(order.amount)) return fail(order, 'Paid amount does not match the order');
  return settle(order, d.reference || order.id, { chapa: d });
}

async function chapaWebhook(req: Request) {
  const raw = await req.text();
  const secret = env('CHAPA_WEBHOOK_SECRET');
  if (!secret) return reply(notConfigured('chapa'), 503);
  const expected = await hmacHex(secret, raw);
  const sigs = [req.headers.get('x-chapa-signature'), req.headers.get('chapa-signature')].map((s) => (s ?? '').toLowerCase());
  if (!sigs.some((s) => safeEqual(s, expected))) return reply({ status: 'failed', message: 'Invalid signature' }, 401);
  const evt = JSON.parse(raw || '{}') as { tx_ref?: string; trx_ref?: string };
  const order = await loadOrder(String(evt.tx_ref ?? evt.trx_ref ?? ''));
  if (!order || order.provider !== 'chapa') return reply({ status: 'ignored' });
  // The webhook only triggers a check: credit happens after Chapa's verify API confirms the payment.
  return reply(await chapaVerifyOrder(order));
}

// ---------------- PaymentProvider: USDT BEP20 ----------------
const USDT_MAINNET = '0x55d398326f99059ff775485246999027b3197955';
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const usdtContract = () => (env('USDT_BEP20_CONTRACT') || USDT_MAINNET).toLowerCase();

async function bsc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(env('BSC_RPC_URL'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await res.json() as { result?: T; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  return j.result as T;
}

async function usdtPrepare(userId: string, body: Json) {
  if (!readiness('usdt_bep20').ready) return notConfigured('usdt_bep20');
  const order = await loadOrder(String(body.orderId), userId);
  if (!order || order.provider !== 'usdt_bep20') return { status: 'failed', message: 'Order not found' };
  return { status: 'ready', address: env('USDT_RECEIVER_ADDRESS'), network: 'BEP20', amount: Number(order.amount).toFixed(2), contract: usdtContract() };
}

async function usdtVerify(userId: string, body: Json) {
  if (!readiness('usdt_bep20').ready) return notConfigured('usdt_bep20');
  const order = await loadOrder(String(body.orderId), userId);
  if (!order || order.provider !== 'usdt_bep20') return { status: 'failed', message: 'Order not found' };
  if (order.status === 'paid') return { status: 'paid', coins: order.coins, duplicate: true };
  const hash = String(body.txHash ?? '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return { status: 'failed', message: 'Enter a valid transaction hash (0x + 64 hex characters)' };
  const receipt = await bsc<{ status: string; blockNumber: string; logs: { address: string; topics: string[]; data: string }[] } | null>('eth_getTransactionReceipt', [hash]);
  if (!receipt) return { status: 'pending', message: 'Transaction not found or not mined yet' };
  if (receipt.status !== '0x1') return { status: 'failed', message: 'Transaction failed on chain' };
  const receiver = env('USDT_RECEIVER_ADDRESS').toLowerCase().replace(/^0x/, '');
  const need = BigInt(Math.round(Number(order.amount) * 100)) * 10n ** 16n; // USDT on BSC has 18 decimals
  const paid = receipt.logs
    .filter((l) => l.address.toLowerCase() === usdtContract() && l.topics[0] === TRANSFER_TOPIC && (l.topics[2] ?? '').toLowerCase().endsWith(receiver))
    .reduce((n, l) => n + BigInt(l.data), 0n);
  if (paid < need) return { status: 'failed', message: 'No USDT (BEP20) transfer of the order amount to the Bee Took address in this transaction' };
  const [head, block] = await Promise.all([
    bsc<string>('eth_blockNumber', []),
    bsc<{ timestamp: string }>('eth_getBlockByNumber', [receipt.blockNumber, false]),
  ]);
  const minConf = Number(env('USDT_MIN_CONFIRMATIONS') || 15);
  const conf = Number(BigInt(head) - BigInt(receipt.blockNumber)) + 1;
  if (conf < minConf) return { status: 'pending', message: `Waiting for confirmations (${conf}/${minConf})` };
  if (Number(BigInt(block.timestamp)) * 1000 < new Date(order.created_at).getTime() - 10 * 60_000) {
    return { status: 'failed', message: 'This transaction was sent before the order was created' };
  }
  return settle(order, hash, { txHash: hash, block: receipt.blockNumber, amount: paid.toString() });
}

// ---------------- PayoutProvider: Telebirr / CBE / BOA / USDT ----------------
type Redeem = { id: string; user_id: string; method: string; fields: Json; coins: number; net_amount: number; currency: string; status: string };

function payoutReadiness(method: string) {
  const mode = env(SECRETS.payout.flag).toLowerCase() || 'off';
  const keys = SECRETS.payout.perMethod[method] ?? [];
  const missing = mode === 'live' ? keys.filter((k) => !env(k)) : [];
  return { mode, ready: mode === 'manual' || (mode === 'live' && missing.length === 0), missing: mode === 'off' ? [SECRETS.payout.flag] : missing };
}

async function setRedeemStatus(id: string, status: string, note?: string, ref?: string) {
  const { data, error } = await admin().rpc(`${P}redeem_set_status`, { p_id: id, p_status: status, p_note: note ?? null, p_provider_ref: ref ?? null });
  if (error) return { status: 'failed', message: error.message };
  return data as Json;
}

/** Sends the payout to the configured gateway for the method. Gateway contract is in docs/wallet-integration.md. */
async function sendPayout(r: Redeem) {
  const [urlKey, keyKey] = SECRETS.payout.perMethod[r.method];
  const res = await fetch(env(urlKey), {
    method: 'POST',
    headers: { Authorization: `Bearer ${env(keyKey)}`, 'Content-Type': 'application/json', 'Idempotency-Key': r.id },
    body: JSON.stringify({ request_id: r.id, method: r.method, amount: r.net_amount, currency: r.currency, recipient: r.fields }),
  });
  const j = await res.json().catch(() => ({})) as { reference?: string; status?: string; message?: string };
  if (!res.ok) return { ok: false, message: j.message ?? `Gateway error ${res.status}` };
  return { ok: true, reference: j.reference ?? '', paid: j.status === 'paid' };
}

async function isAdmin(userId: string) {
  const { data } = await admin().from(`${P}profiles`).select('is_admin').eq('id', userId).maybeSingle();
  return !!data?.is_admin;
}

async function payout(req: Request, body: Json) {
  if (body.action === 'callback') {
    const raw = JSON.stringify(body.payload ?? {});
    const secret = env(SECRETS.payout.webhook);
    if (!secret) return reply({ status: 'not_configured', missing: [SECRETS.payout.webhook] }, 503);
    if (!safeEqual((req.headers.get('x-payout-signature') ?? '').toLowerCase(), await hmacHex(secret, raw))) return reply({ status: 'failed', message: 'Invalid signature' }, 401);
    const p = body.payload as { request_id?: string; status?: string; reference?: string; reason?: string };
    if (!p?.request_id || !['paid', 'failed', 'rejected'].includes(String(p.status))) return reply({ status: 'failed', message: 'Bad payload' }, 400);
    return reply(await setRedeemStatus(p.request_id, String(p.status), p.reason, p.reference));
  }

  const user = await currentUser(req);
  if (!user) return reply({ status: 'failed', message: 'Please sign in' }, 401);
  if (!(await isAdmin(user.id))) return reply({ status: 'failed', message: 'Admins only' }, 403);

  if (body.action === 'status') {
    return reply({ status: 'ok', methods: Object.fromEntries(Object.keys(SECRETS.payout.perMethod).map((m) => [m, payoutReadiness(m)])) });
  }
  if (body.action === 'list') {
    const { data } = await admin().from(`${P}redeem_requests`).select('*').in('status', ['pending', 'processing']).order('created_at').limit(100);
    return reply({ status: 'ok', requests: data ?? [] });
  }
  const { data: r } = await admin().from(`${P}redeem_requests`).select('*').eq('id', String(body.requestId)).maybeSingle();
  if (!r) return reply({ status: 'failed', message: 'Request not found' }, 404);
  const req0 = r as Redeem;

  if (body.action === 'reject') return reply(await setRedeemStatus(req0.id, 'rejected', String(body.note ?? 'Rejected by admin')));
  if (body.action === 'mark_paid') {
    // Manual payout: the admin sent the money outside the app and records the reference.
    if (payoutReadiness(req0.method).mode !== 'manual') return reply({ status: 'failed', message: 'mark_paid is only allowed with PAYOUT_MODE=manual' }, 400);
    return reply(await setRedeemStatus(req0.id, 'paid', String(body.note ?? 'Paid manually'), String(body.reference ?? '')));
  }
  if (body.action === 'process') {
    const ready = payoutReadiness(req0.method);
    if (ready.mode !== 'live' || !ready.ready) return reply({ status: 'not_configured', message: `Automatic ${req0.method} payouts are not configured`, missing: ready.missing });
    if (req0.status !== 'pending') return reply({ status: 'failed', message: `Request is ${req0.status}` }, 400);
    await setRedeemStatus(req0.id, 'processing', 'Sent to payout gateway');
    const out = await sendPayout(req0).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (!out.ok) return reply(await setRedeemStatus(req0.id, 'failed', out.message));
    if ('paid' in out && out.paid) return reply(await setRedeemStatus(req0.id, 'paid', 'Paid by gateway', out.reference));
    return reply({ status: 'processing', reference: 'reference' in out ? out.reference : '' });
  }
  return reply({ status: 'failed', message: 'Unknown action' }, 400);
}

// ---------------- router ----------------
// Each slug can be deployed on its own, or `verify-purchase` alone can serve every route:
// ?fn=chapa-webhook | ?fn=usdt-verify | ?fn=payout (see docs/wallet-integration.md).
export async function handle(slug: 'verify-purchase' | 'chapa-webhook' | 'usdt-verify' | 'payout' | 'google-play-rtdn', req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ status: 'failed', message: 'POST only' }, 405);
  const fn = new URL(req.url).searchParams.get('fn');
  const route = fn === 'chapa-webhook' || fn === 'usdt-verify' || fn === 'payout' || fn === 'google-play-rtdn' ? fn : slug;
  try {
    if (route === 'chapa-webhook') return await chapaWebhook(req);
    if (route === 'google-play-rtdn') return await googlePlayRtdn(req);
    const body = await req.json().catch(() => ({})) as Json;
    if (route === 'payout') return await payout(req, body);
    if (body.action === 'google_play_sync_voided') return reply(await googlePlaySyncVoided(req));
    const user = await currentUser(req);
    if (!user) return reply({ status: 'failed', message: 'Please sign in' }, 401);
    if (route === 'usdt-verify' || body.action === 'usdt_prepare' || body.action === 'usdt_verify') {
      return reply(body.action === 'prepare' || body.action === 'usdt_prepare' ? await usdtPrepare(user.id, body) : await usdtVerify(user.id, body));
    }
    switch (body.action) {
      case 'status':
        return reply({ status: 'ok', providers: { google_play: readiness('google_play'), chapa: readiness('chapa'), usdt_bep20: readiness('usdt_bep20') } });
      case 'google_play_verify': return reply(await googlePlayVerify(user.id, body));
      case 'chapa_init': return reply(await chapaInit(user.id, user.email, body));
      case 'chapa_verify': {
        const order = await loadOrder(String(body.orderId), user.id);
        if (!order || order.provider !== 'chapa') return reply({ status: 'failed', message: 'Order not found' });
        return reply(await chapaVerifyOrder(order));
      }
      default: return reply({ status: 'failed', message: 'Unknown action' }, 400);
    }
  } catch (e) {
    return reply({ status: 'failed', message: e instanceof Error ? e.message : String(e) }, 500);
  }
}
