// Shared beauty selection (Create, Go Live, recording, editor round-trips). Persisted in AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { BeautyLevels } from '../../modules/gpupixel-camera';

export type BeautyPreset = { id: string; name: string; levels: BeautyLevels | null };

/** First entry "Adjust" uses the user's own slider values; the other 9 are fixed, balanced looks. */
export const PRESETS: BeautyPreset[] = [
  { id: 'adjust', name: 'Adjust', levels: null },
  { id: 'natural', name: 'Natural', levels: { smoothing: 0.35, whitening: 0.15, thinFace: 0.1, bigEyes: 0.05 } },
  { id: 'soft', name: 'Soft', levels: { smoothing: 0.6, whitening: 0.25, thinFace: 0.15, bigEyes: 0.1 } },
  { id: 'clear', name: 'Clear', levels: { smoothing: 0.75, whitening: 0.3, thinFace: 0.1, bigEyes: 0.1 } },
  { id: 'glow', name: 'Glow', levels: { smoothing: 0.55, whitening: 0.55, thinFace: 0.15, bigEyes: 0.1 } },
  { id: 'fair', name: 'Fair', levels: { smoothing: 0.5, whitening: 0.8, thinFace: 0.1, bigEyes: 0.05 } },
  { id: 'porcelain', name: 'Porcelain', levels: { smoothing: 0.95, whitening: 0.6, thinFace: 0.2, bigEyes: 0.15 } },
  { id: 'slim', name: 'Slim', levels: { smoothing: 0.5, whitening: 0.3, thinFace: 0.7, bigEyes: 0.15 } },
  { id: 'doll', name: 'Doll', levels: { smoothing: 0.7, whitening: 0.4, thinFace: 0.45, bigEyes: 0.6 } },
  { id: 'glam', name: 'Glam', levels: { smoothing: 0.85, whitening: 0.5, thinFace: 0.55, bigEyes: 0.35 } },
];

export type BeautyState = { preset: string; custom: BeautyLevels };
const KEY = 'bee.beauty.v1';
let state: BeautyState = { preset: 'soft', custom: { smoothing: 0.6, whitening: 0.3, thinFace: 0.3, bigEyes: 0.2 } };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

void AsyncStorage.getItem(KEY).then((raw) => {
  if (!raw) return;
  try {
    const v = JSON.parse(raw) as BeautyState;
    if (PRESETS.some((p) => p.id === v.preset) && v.custom) { state = { preset: v.preset, custom: { ...state.custom, ...v.custom } }; emit(); }
  } catch { /* keep defaults */ }
}).catch(() => undefined);

function save(next: BeautyState) {
  state = next;
  emit();
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

export const selectPreset = (id: string) => save({ ...state, preset: id });
/** Commit Adjust values (called on slider release, not while dragging). */
export const commitCustom = (custom: BeautyLevels) => save({ ...state, custom });
export const levelsOf = (s: BeautyState): BeautyLevels => PRESETS.find((p) => p.id === s.preset)?.levels ?? s.custom;

export function useBeauty(): BeautyState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
}
