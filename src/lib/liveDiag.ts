// Live diagnostics: a short in-memory log of what the camera, the filter, the encoder and the phone's audio are doing, so a
// fault can be read at the exact moment it happens. Nothing leaves the phone unless the user copies the log himself.
import { useSyncExternalStore } from 'react';

const MAX = 400;
const lines: string[] = [];
let shown = false; // the panel on the live screen (Live settings → Diagnostics)
let summary: string[] = [];
const subs = new Set<() => void>();
let snap = { shown, summary };
const emit = () => { snap = { shown, summary }; subs.forEach((f) => f()); };

export function diag(tag: string, text: string) {
  const line = `${new Date().toISOString().slice(11, 23)} [${tag}] ${text}`;
  lines.push(line);
  if (lines.length > MAX) lines.shift();
  if (shown || __DEV__) console.log(`[live] ${line}`);
}
export const diagShown = () => shown;
export function setDiagShown(on: boolean) { shown = on; emit(); }
/** The current numbers, one short line each (only kept while the panel is open). */
export function setDiagSummary(l: string[]) { if (!shown) return; summary = l; emit(); }
export const diagText = () => [...summary, '', ...lines].join('\n');
export const useDiag = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => snap);
