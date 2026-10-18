// Android: Google Play Billing via expo-iap. Coins are credited only after the server verifies the
// purchase token (edge function verify-purchase); the purchase is consumed only after that succeeds.
import { finishTransaction, initConnection, fetchProducts, purchaseErrorListener, purchaseUpdatedListener, requestPurchase } from 'expo-iap';
import type { PurchaseOutcome } from './types';

export const googlePlaySupported = true;

let connection: Promise<boolean> | null = null;
const connect = () => {
  connection ??= Promise.resolve(initConnection()).then(Boolean).catch(() => { connection = null; return false; });
  return connection;
};

export async function buyWithGooglePlay(
  productId: string, orderId: string, verify: (purchaseToken: string, orderId: string) => Promise<PurchaseOutcome>,
): Promise<PurchaseOutcome> {
  if (!(await connect())) return { status: 'failed', message: 'Google Play is not available on this device' };
  return new Promise<PurchaseOutcome>((resolve) => {
    let done = false;
    const finish = (o: PurchaseOutcome) => {
      if (done) return;
      done = true; updated.remove(); failed.remove(); resolve(o);
    };
    const updated = purchaseUpdatedListener((p) => {
      if (p.productId !== productId) return;
      if (p.purchaseState === 'pending') {
        finish({ status: 'pending', message: 'Payment is pending in Google Play. Coins arrive after it completes.' });
        return;
      }
      const order = ('obfuscatedProfileIdAndroid' in p && p.obfuscatedProfileIdAndroid) || orderId;
      void verify(p.purchaseToken ?? '', order).then(async (out) => {
        if (out.status === 'paid') await Promise.resolve(finishTransaction({ purchase: p, isConsumable: true })).catch(() => undefined);
        finish(out);
      }).catch((e: unknown) => finish({ status: 'failed', message: e instanceof Error ? e.message : String(e) }));
    });
    const failed = purchaseErrorListener((e) => {
      finish(String(e.code) === 'user-cancelled' ? { status: 'cancelled' } : { status: 'failed', message: e.message });
    });
    void Promise.resolve(fetchProducts({ skus: [productId], type: 'in-app' }))
      .then((list) => {
        if (!list || list.length === 0) {
          finish({ status: 'not_configured', message: `Product "${productId}" is not set up in Google Play Console yet` });
          return undefined;
        }
        return requestPurchase({ request: { google: { skus: [productId], obfuscatedProfileId: orderId } }, type: 'in-app' });
      })
      .catch((e: unknown) => finish({ status: 'failed', message: e instanceof Error ? e.message : String(e) }));
  });
}
