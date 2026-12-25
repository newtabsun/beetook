// Desu lives above all pages: `full` = his own page, `mini` = the small round button that stays on every page.
import { useEffect, useSyncExternalStore } from 'react';

export type DesuMode = 'closed' | 'full' | 'mini';
let mode: DesuMode = 'closed';
let away = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function setDesuMode(next: DesuMode) { if (next !== mode) { mode = next; emit(); } }
export const openDesu = () => setDesuMode('full');
export const useDesuMode = () => useSyncExternalStore(subscribe, () => mode, () => mode);

/** While the camera or an own live needs the microphone, the small button steps aside. */
export function useDesuAway(on: boolean) {
  useEffect(() => {
    if (!on) return undefined;
    away++; emit();
    return () => { away--; emit(); };
  }, [on]);
}
export const useIsDesuAway = () => useSyncExternalStore(subscribe, () => away > 0, () => away > 0);
