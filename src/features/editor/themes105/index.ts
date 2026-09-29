/** 105 themes registry — same ids/keys as web (`x:<id>`); logic is the verbatim engine.js. */
import { THEMES } from './engine.js';

export interface Theme105 { id: number; name: string; cat: string; desc: string }

export const THEMES_105: Theme105[] = THEMES.map(({ id, name, cat, desc }) => ({ id, name, cat, desc }));
export const CANVAS_W = 720;
export const CANVAS_H = 1280;

const CAT_LABELS: Record<string, string> = {
  neon_curtain: 'Neon Curtain', ethio_flag: 'Ethiopian Flag', ethio_visualizer: 'Ethio Visualizer',
  heart_visualizer: 'Heart Visualizer', nightclub: 'Nightclub', exaggerated: 'Exaggerated',
};
export const catLabel = (c: string) => CAT_LABELS[c] ?? c.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
export const THEME105_CATS = Array.from(new Set(THEMES_105.map((t) => t.cat)));
export const theme105Key = (id: number) => `x:${id}`;
