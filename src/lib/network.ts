// Connectivity + Data Saver state shared by players, uploads and banners (no native dependency).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

export interface NetState { online: boolean; slow: boolean }

const PROBE = 'https://www.gstatic.com/generate_204';
const SLOW_MS = 2500;
let state: NetState = { online: true, slow: false };
const subs = new Set<(n: NetState) => void>();

function update(next: Partial<NetState>) {
  const n = { ...state, ...next };
  if (n.online === state.online && n.slow === state.slow) return;
  state = n;
  subs.forEach((f) => f(state));
}

/** Measures reachability and latency; updates the shared state. */
export async function probe(): Promise<boolean> {
  const t0 = Date.now();
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    await fetch(`${PROBE}?t=${t0}`, { cache: 'no-store', signal: ctl.signal, ...(Platform.OS === 'web' ? { mode: 'no-cors' as RequestMode } : {}) });
    update({ online: true, slow: Date.now() - t0 > SLOW_MS });
    return true;
  } catch {
    update({ online: false });
    return false;
  } finally { clearTimeout(to); }
}

let started = false;
function start() {
  if (started) return;
  started = true;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener('online', () => void probe());
    window.addEventListener('offline', () => update({ online: false }));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) update({ online: false });
  }
  const loop = async () => { await probe(); setTimeout(() => void loop(), state.online ? 15000 : 4000); };
  void loop();
}

export function getNetwork(): NetState { start(); return state; }

export function useNetwork(): NetState {
  const [n, setN] = useState(getNetwork());
  useEffect(() => { subs.add(setN); setN(state); return () => { subs.delete(setN); }; }, []);
  return n;
}

/** Calls `cb` once the connection is online and not slow (checked every 5 s). Returns a cancel function. */
export function whenGood(cb: () => void): () => void {
  let dead = false;
  const tick = async () => {
    if (dead) return;
    await probe();
    if (dead) return;
    if (state.online && !state.slow) cb(); else setTimeout(() => void tick(), 5000);
  };
  const t = setTimeout(() => void tick(), 4000);
  return () => { dead = true; clearTimeout(t); };
}

/** Cloudflare Stream HLS → same manifest capped to a low bitrate. Null when no low variant exists. */
export function lowQuality(uri: string): string | null {
  return /videodelivery\.net\/[^/]+\/manifest\/video\.m3u8/.test(uri) ? `${uri.split('?')[0]}?clientBandwidthHint=0.4` : null;
}

const SAVER_KEY = 'beetook_data_saver_v1';
let saver = false;
const saverSubs = new Set<(on: boolean) => void>();
void AsyncStorage.getItem(SAVER_KEY).then((v) => { if (v === '1') { saver = true; saverSubs.forEach((f) => f(true)); } }).catch(() => undefined);

// One-time "Data Saver is on" notice. Persisted separately (never cleared on logout); reset only off→on.
const NOTICE_KEY = 'beetook_data_saver_notice_seen_v1';
let noticeSeen = false;
const noticeSubs = new Set<(seen: boolean) => void>();
void AsyncStorage.getItem(NOTICE_KEY).then((v) => { if (v === '1') { noticeSeen = true; noticeSubs.forEach((f) => f(true)); } }).catch(() => undefined);

function setNoticeSeen(seen: boolean) {
  noticeSeen = seen;
  noticeSubs.forEach((f) => f(seen));
  void AsyncStorage.setItem(NOTICE_KEY, seen ? '1' : '0').catch(() => undefined);
}

export function markDataSaverNoticeSeen() { if (!noticeSeen) setNoticeSeen(true); }

export function useDataSaverNoticeSeen(): boolean {
  const [s, setS] = useState(noticeSeen);
  useEffect(() => { noticeSubs.add(setS); setS(noticeSeen); return () => { noticeSubs.delete(setS); }; }, []);
  return s;
}

export function setDataSaver(on: boolean) {
  if (on && !saver) setNoticeSeen(false);
  saver = on;
  saverSubs.forEach((f) => f(on));
  void AsyncStorage.setItem(SAVER_KEY, on ? '1' : '0').catch(() => undefined);
}

export function useDataSaver(): boolean {
  const [on, setOn] = useState(saver);
  useEffect(() => { saverSubs.add(setOn); setOn(saver); return () => { saverSubs.delete(setOn); }; }, []);
  return on;
}
