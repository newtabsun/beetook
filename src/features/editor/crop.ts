// Crop maths without any view, shared by the preview and the exporters.
import type { MediaEdit } from './edit';

export type CropRect = { x: number; y: number; w: number; h: number };
export const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };
const MIN = 0.1;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Current crop rect; converts the legacy percent insets. */
export function cropOf(e?: MediaEdit | null): CropRect {
  if (e?.cropRect) return e.cropRect;
  const c = e?.crop;
  if (!c) return FULL_CROP;
  return { x: c.l / 100, y: c.t / 100, w: Math.max(MIN, 1 - (c.l + c.r) / 100), h: Math.max(MIN, 1 - (c.t + c.b) / 100) };
}

/** Cover-scale the crop rect to the frame, keeping its center but never revealing outside the media. */
export function cropTransform(r: CropRect, W: number, H: number) {
  if (!W || !H || (r.w >= 0.999 && r.h >= 0.999)) return [];
  const s = Math.max(1 / r.w, 1 / r.h);
  const half = 1 / (2 * s);
  const cx = clamp(r.x + r.w / 2, half, 1 - half);
  const cy = clamp(r.y + r.h / 2, half, 1 - half);
  return [{ translateX: (0.5 - cx) * W * s }, { translateY: (0.5 - cy) * H * s }, { scale: s }];
}

