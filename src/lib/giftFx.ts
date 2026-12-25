/** Tiny event bus: any screen calls playGift(); the single GiftFxHost (mounted once in App) plays the animation queue. */
import type { GiftItem } from './gifts';

export interface GiftPlay { gift: GiftItem; qty: number; from: string; to?: string }
type Listener = (p: GiftPlay) => void;
const listeners = new Set<Listener>();

export const onGiftPlay = (l: Listener) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const playGift = (p: GiftPlay) => listeners.forEach((l) => l(p));

/** Where the side banners stand (px from the bottom). The live moves them above the open gift box; null = usual place. */
let base: number | null = null;
const baseListeners = new Set<(b: number | null) => void>();
export const giftLaneBase = () => base;
export const setGiftLaneBase = (b: number | null) => { base = b; baseListeners.forEach((l) => l(b)); };
export const onGiftLaneBase = (l: (b: number | null) => void) => { baseListeners.add(l); return () => { baseListeners.delete(l); }; };
