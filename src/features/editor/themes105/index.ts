/** Theme registry. Web: 105 canvas themes (engine.js). Android/iOS: native Skia-free themes (../motion). */
import { Platform } from 'react-native';
import { THEMES } from './engine.js';
import { NATIVE_THEME_CATS, NATIVE_THEMES } from '../motion';

export interface Theme105 { id: number; name: string; cat: string; desc: string }

const WEB = Platform.OS === 'web';
export const THEMES_105: Theme105[] = WEB
  ? THEMES.map(({ id, name, cat, desc }: Theme105) => ({ id, name, cat, desc }))
  : NATIVE_THEMES.map(({ id, name, cat, desc }) => ({ id, name, cat, desc }));
export const CANVAS_W = 720;
export const CANVAS_H = 1280;

const CAT_LABELS: Record<string, string> = {
  neon_curtain: 'Neon Curtain', ethio_flag: 'Ethiopian Flag', ethio_visualizer: 'Ethio Visualizer',
  heart_visualizer: 'Heart Visualizer', nightclub: 'Nightclub', exaggerated: 'Exaggerated', ...NATIVE_THEME_CATS,
};
export const catLabel = (c: string) => CAT_LABELS[c] ?? c.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
export const THEME105_CATS = Array.from(new Set(THEMES_105.map((t) => t.cat)));
export const theme105Key = (id: number) => `x:${id}`;
