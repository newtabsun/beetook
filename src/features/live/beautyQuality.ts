// Quality steps of the web beauty filter: `out` = short side of the published picture, `blur` = short side of the blur's
// working image, `rounds` = blur rounds. Best first. A slow phone steps down; after the last step the plain camera is used.
export const BEAUTY_QUALITY = [{ out: 540, blur: 320, rounds: 2 }, { out: 540, blur: 240, rounds: 1 }, { out: 432, blur: 200, rounds: 1 }, { out: 360, blur: 160, rounds: 1 }];
/** Share of the time the filter may be at work. Below it every camera frame is still filtered in time, however long one takes
 *  (27 ms per frame at 24 fps = 0.65: fine). A fixed limit in ms switched the filter off on phones that kept up well. */
export const BEAUTY_MAX_BUSY = 0.88;
/** So much room to spare for half a minute: try the next better step again (the start of a live is the busiest moment). */
export const BEAUTY_EASY = 0.4;
export interface BeautyStats { fps: number; waitMs: number; beautyMs: number; maxMs: number; dropped: number; step: number; w: number; h: number }
