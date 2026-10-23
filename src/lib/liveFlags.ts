// Live-room "safe mode": every feature that runs after the LiveKit connection can be switched off from the diag panel,
// so a freeze can be isolated on the device. Minimal host = connect + mic/camera publish + End Live only.
// Flags persist (AsyncStorage) so a safe mode survives an app restart.
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { jsMark } from '../../modules/gpupixel-camera';

export type LiveFlag = 'game' | 'seats' | 'chat' | 'likes' | 'speakers' | 'meta' | 'beauty' | 'diag';
export const LIVE_FLAGS: { key: LiveFlag; label: string }[] = [
  { key: 'game', label: 'game' }, { key: 'seats', label: 'seats/peer video' }, { key: 'chat', label: 'chat/realtime' },
  { key: 'likes', label: 'likes' }, { key: 'speakers', label: 'speaker/quality' }, { key: 'meta', label: 'metadata' },
  { key: 'beauty', label: 'beauty module' }, { key: 'diag', label: 'diag log' },
];
type Flags = Record<LiveFlag, boolean>;
const ALL_ON: Flags = { game: true, seats: true, chat: true, likes: true, speakers: true, meta: true, beauty: true, diag: true };
const MINIMAL: Flags = { game: false, seats: false, chat: false, likes: false, speakers: false, meta: false, beauty: false, diag: true };
const KEY = 'bee.liveFlags.v1';

let flags: Flags = { ...ALL_ON };
const subs = new Set<() => void>();
const emit = () => { subs.forEach((f) => f()); void AsyncStorage.setItem(KEY, JSON.stringify(flags)).catch(() => undefined); };
void AsyncStorage.getItem(KEY).then((v) => { if (v) { flags = { ...ALL_ON, ...(JSON.parse(v) as Partial<Flags>) }; subs.forEach((f) => f()); } }).catch(() => undefined);

/** Read at event time (handlers registered once can still obey a flag changed later). */
export const liveFlag = (k: LiveFlag) => flags[k];
export function setLiveFlag(k: LiveFlag, on: boolean) { flags = { ...flags, [k]: on }; jsMark(`flag ${k}=${on ? 'on' : 'off'}`); emit(); }
export function setMinimalHost(on: boolean) { flags = on ? { ...MINIMAL } : { ...ALL_ON }; jsMark(`safe mode ${on ? 'ON' : 'OFF'}`); emit(); }
export const isMinimal = (f: Flags) => (Object.keys(MINIMAL) as LiveFlag[]).every((k) => f[k] === MINIMAL[k]);
export function useLiveFlags(): Flags {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => flags, () => flags);
}

/** Synchronous entry/exit marks into the native freeze report: a handler that never returns shows "> name" without "< name". */
export function traced<A extends unknown[], R>(name: string, fn: (...a: A) => R): (...a: A) => R {
  return (...a: A) => { jsMark(`> ${name}`); try { return fn(...a); } finally { jsMark(`< ${name}`); } };
}
/** Same for effect bodies: call at the top of an effect. */
export const fxMark = (name: string) => jsMark(`fx ${name}`);
