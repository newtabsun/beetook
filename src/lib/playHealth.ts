// "Is the video on screen safe?" Upcoming videos are loaded only while the current one has enough buffered, so loading ahead
// never takes the line away from what the person is watching.
import { useEffect, useState } from 'react';

let ok = false;
const subs = new Set<(v: boolean) => void>();
export function setPlayHealth(v: boolean) { if (v !== ok) { ok = v; subs.forEach((f) => f(v)); } }
export function usePlayHealth(): boolean {
  const [v, setV] = useState(ok);
  useEffect(() => { subs.add(setV); setV(ok); return () => { subs.delete(setV); }; }, []);
  return v;
}
/** Enough in the buffer to survive a short dip: 8 s ahead, or everything up to the end. */
export const isHealthy = (now: number, buffered: number, dur: number) => dur > 0 && (buffered - now >= 8 || buffered >= dur - 0.4);
