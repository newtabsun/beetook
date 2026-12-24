// Quality steps of the web beauty filter: `out` = short side of the published picture, `blur` = short side of the blur's
// working image, `rounds` = blur rounds. Best first. A slow phone steps down; after the last step the plain camera is used.
export const BEAUTY_QUALITY = [{ out: 540, blur: 320, rounds: 2 }, { out: 540, blur: 240, rounds: 1 }, { out: 432, blur: 200, rounds: 1 }, { out: 360, blur: 160, rounds: 1 }];
/** Average time one frame may take. At 24 frames per second a frame lasts 42 ms, and the encoder needs its part of it too. */
export const BEAUTY_BUDGET_MS = 20;
export interface BeautyStats { fps: number; waitMs: number; beautyMs: number; maxMs: number; dropped: number; step: number; w: number; h: number }
