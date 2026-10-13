// Small in-memory "stale-while-revalidate" cache: a screen shows its last data instantly when the user
// returns to it, and only asks the server again when the data is older than its TTL, was invalidated by
// a change the app made itself, or Realtime reported a change. Cleared when the signed-in account changes.
import { supabase } from './supabase';

type Entry = { data: unknown; at: number; stale: boolean };
const store = new Map<string, Entry>();

export function peek<T>(key: string): T | undefined {
  return store.get(key)?.data as T | undefined;
}

export function put<T>(key: string, data: T) {
  store.set(key, { data, at: Date.now(), stale: false });
}

/** True when there is no cached value, it was invalidated, or it is older than `maxAgeMs`. */
export function needsRefresh(key: string, maxAgeMs: number): boolean {
  const e = store.get(key);
  return !e || e.stale || Date.now() - e.at > maxAgeMs;
}

/** Marks every key starting with `prefix` as stale (it is still shown, then refreshed quietly). */
export function invalidate(prefix: string) {
  store.forEach((e, k) => { if (k.startsWith(prefix)) e.stale = true; });
}

let owner: string | null | undefined;
supabase.auth.onAuthStateChange((_event, session) => {
  const id = session?.user.id ?? null;
  if (owner !== undefined && id !== owner) store.clear();
  owner = id;
});
