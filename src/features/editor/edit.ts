/** Serializable edit result shared by the post flow, drafts and feed (mirrors web EditResult subset). */
export interface MediaEdit {
  themeId?: number;
  seconds?: number;
  trimStart?: number;
  trimEnd?: number;
  speed?: number;
  muted?: boolean;
}

export const SLIDE_SECONDS = [1, 1.5, 2, 3, 5];
export const VIDEO_SPEEDS = [0.5, 1, 1.5, 2];
export const DEFAULT_THEME_ID = 901;
