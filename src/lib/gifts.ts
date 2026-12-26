/** Gift catalog: the single source of truth is the `gift_catalog` table. Names, emoji, tiers and prices are only
 *  displayed here; the send_gift RPC re-reads the price from the same table, so the client never decides what a gift costs. */
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { supabase, T } from './supabase';

export type GiftTier = 1 | 2 | 3 | 4 | 5;
/** Own picture of a gift. `src`: file name in public/gifts, `r`: height / width, `fx`: how it moves, `glow`: light behind it, `ribbon`: empty banner on the picture for the
 *  sender's name (centre x, centre y, width as parts of the picture, turn in degrees). */
export interface GiftArt { src: string; r?: number; fx?: string; glow?: string; /** Has a transparent video, public/gifts/<src>.mp4. */ video?: boolean; ribbon?: [number, number, number, number] }
export interface GiftItem { id: string; emoji: string; name: string; coins: number; price: number; tier: GiftTier; sort_order: number; active: boolean; art: GiftArt | null }

const ART_BASE = Platform.OS === 'web' ? '' : (process.env.EXPO_PUBLIC_GIFT_URL ?? 'https://www.beetook.com');
/** s = 256 px (list, side banner), l = 720 px (centre animation, tier 3 and up). */
/** light = the same film in a third of the bytes, for slow lines. */
export const giftVideo = (art: GiftArt, light = false) => `${ART_BASE}/gifts/${art.src}${light ? '-q' : ''}.mp4`;
export const giftPicture = (art: GiftArt, size: 's' | 'l' = 's') => `${ART_BASE}/gifts/${art.src}-${size}.webp`;

/** Presentation per tier (colors used by emblems, picker headers and the full-screen animation). */
export const TIERS: Record<GiftTier, { label: string; c1: string; c2: string; dark: string }> = {
  1: { label: 'Basic', c1: '#7DD3FC', c2: '#0EA5E9', dark: '#0B2A3D' },
  2: { label: 'Popular', c1: '#FDE68A', c2: '#F59E0B', dark: '#3A2606' },
  3: { label: 'Premium', c1: '#F9A8D4', c2: '#DB2777', dark: '#3B0A27' },
  4: { label: 'Elite', c1: '#FCA5A5', c2: '#DC2626', dark: '#3B0B0B' },
  5: { label: 'Legendary', c1: '#FDE047', c2: '#A855F7', dark: '#24083D' },
};

const TTL_MS = 5 * 60_000;
let cache: GiftItem[] | null = null;
let loadedAt = 0;
let inflight: Promise<GiftItem[]> | null = null;

export function loadGiftCatalog(force = false): Promise<GiftItem[]> {
  if (cache && !force && Date.now() - loadedAt < TTL_MS) return Promise.resolve(cache);
  if (inflight) return inflight;
  inflight = (async () => {
    const { data, error } = await supabase.from(T.giftCatalog).select('*').order('sort_order');
    if (error) throw new Error(error.message);
    cache = (data ?? []).map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, coins: Number(g.coins), price: Number(g.coins), tier: Number(g.tier) as GiftTier, sort_order: Number(g.sort_order), active: g.active !== false, art: (g.art as GiftArt | null | undefined)?.src ? g.art as GiftArt : null }));
    loadedAt = Date.now();
    return cache;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Also finds gifts that are no longer sold, so old history keeps its names. */
export const giftById = (id: string): GiftItem | undefined => cache?.find((g) => g.id === id);

const onSale = (g: GiftItem[] | null) => (g ?? []).filter((x) => x.active);
export function useGiftCatalog() {
  const [gifts, setGifts] = useState<GiftItem[]>(onSale(cache));
  const [loading, setLoading] = useState(!cache);
  useEffect(() => {
    let alive = true;
    loadGiftCatalog().then((g) => { if (alive) setGifts(onSale(g)); }).catch(() => undefined).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);
  const reload = useCallback(() => {
    setLoading(true);
    loadGiftCatalog(true).then((g) => setGifts(onSale(g))).catch(() => undefined).finally(() => setLoading(false));
  }, []);
  return { gifts, loading, reload };
}

/** Wallet history stores the sub-title as "<gift id> ×<qty>"; show "🌹 Rose ×3" when the id is in the catalog. */
export function giftSubLabel(sub: string): string {
  const m = /^([a-z0-9_]+) [×x](\d+)$/.exec(sub);
  const g = m ? giftById(m[1]) : undefined;
  return g && m ? `${g.art ? '🎁' : g.emoji} ${g.name} ×${m[2]}` : sub;
}

/** Truncated compact count: 999→999, 1999→1.9k, 1_000_000→1M. */
export function formatGiftCount(n: number): string {
  const t = (v: number) => (Math.floor(v * 10) / 10).toString();
  if (n >= 1_000_000) return `${t(n / 1_000_000)}M`;
  if (n >= 1_000) return `${t(n / 1_000)}k`;
  return String(n);
}
export const formatCoins = (n: number) => n.toLocaleString('en-US');
