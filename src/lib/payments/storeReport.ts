// Turns what Google Play answered into one short line for the buyer and a full report for administrators.
import type { StoreCheck } from './types';

export const PLAY_APP_ID = 'com.beetook.app';
export interface StoreFacts {
  install: { id: string; from: string; store: string } | null;
  connected: boolean; connectError: string;
  wanted: string[]; found: string[]; /** Why the others are missing, in Google's words. */ reasons: string[]; queryError: string;
}

export function reportStore(f: StoreFacts): StoreCheck {
  const missing = f.wanted.filter((x) => !f.found.includes(x));
  const testApp = !!f.install && f.install.id !== PLAY_APP_ID;
  const fromPlay = f.install?.from === 'com.android.vending';
  const ok = f.connected && !f.queryError && missing.length === 0;
  const lines = [
    `App: ${f.install?.id ?? 'unknown'}${testApp ? ' (test app)' : ''}`,
    `Installed by: ${f.install ? (fromPlay ? 'Google Play' : f.install.from || 'a file (not Google Play)') : 'unknown'}`,
    `Play Store on this phone: ${f.install ? f.install.store || 'missing' : 'unknown'}`,
    `Connection to Google Play Billing: ${f.connected ? 'OK' : `failed (${f.connectError || 'no reason given'})`}`,
    ...(f.connected ? [f.queryError ? `Product list: failed (${f.queryError})` : `Products for sale: ${f.found.length} of ${f.wanted.length}`] : []),
    ...(f.connected && missing.length ? [`Not for sale here: ${missing.join(', ')}`, `Google's reason: ${f.reasons.join(', ') || 'none given'}`] : []),
  ];
  const todo: string[] = [];
  if (!ok) {
    if (testApp) todo.push(`This is the test app. Google Play sells only in ${PLAY_APP_ID}: install the app from a Play Console test track.`);
    else {
      if (!f.connected) todo.push('Open the Play Store on this phone, sign in to a Google account and update it.');
      if (f.connected && !f.queryError && f.found.length === 0) {
        todo.push('Play Console: publish a release on a track (Internal testing is enough).');
        todo.push('Play Console: Monetize with Play > Products > One-time products: create every product ID above and set it to Active.');
        todo.push('Play Console: finish the payments profile (merchant account).');
        if (!fromPlay) todo.push('Join the test with the same Google account and install the app from its Play link.');
        todo.push('New products can take a few hours to appear.');
      } else if (f.connected && !f.queryError && missing.length) todo.push('Play Console: create the missing product IDs with exactly these names and set them to Active.');
      if (f.queryError) todo.push('Check the internet connection and try again. If it stays, send this report.');
    }
  }
  const message = ok ? 'Google Play is ready'
    : !f.connected ? 'Google Play is not available on this phone. Update the Play Store and sign in.'
      : f.queryError ? 'No connection to Google Play. Try again.'
        : 'Google Play purchases are not open yet. Please try again later.';
  return { ok, message, lines: [...lines, ...todo.map((x) => `To do: ${x}`)] };
}
