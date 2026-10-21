// Boost packages — identical to app/frontend/src/lib/boost.ts. Price is re-computed server-side (009).
import { supabase } from './supabase';

export type BoostKind = 'views' | 'likes' | 'comments' | 'profileViews' | 'liveViewers';

export interface BoostType { kind: BoostKind; tab: string; unit: string; rate: number; amounts: number[]; example: [number, number] }

export const BOOST_TYPES: BoostType[] = [
  { kind: 'views', tab: 'Video views', unit: 'views', rate: 0.5, example: [500, 250],
    amounts: [500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6] },
  { kind: 'likes', tab: 'Likes', unit: 'likes', rate: 12.5, example: [4, 50],
    amounts: [4, 10, 20, 40, 100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4] },
  { kind: 'comments', tab: 'Comments', unit: 'comments', rate: 25, example: [2, 50],
    amounts: [2, 5, 10, 20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4] },
  { kind: 'profileViews', tab: 'Profile views', unit: 'profile views', rate: 5, example: [20, 100],
    amounts: [20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5] },
  { kind: 'liveViewers', tab: 'Live viewers', unit: 'live viewers', rate: 10, example: [1, 10],
    amounts: [10, 25, 50, 100, 250, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4] },
];

export function discountFor(type: BoostType, amount: number): number {
  const a = type.amounts;
  if (amount >= a[10]) return 15;
  if (amount >= a[8]) return 10;
  if (amount >= a[4]) return 5;
  return 0;
}
export const priceFor = (t: BoostType, n: number) => Math.max(1, Math.ceil(n * t.rate * (1 - discountFor(t, n) / 100) - 1e-9));
export const basePriceFor = (t: BoostType, n: number) => Math.ceil(n * t.rate - 1e-9);
export const customLimits = (t: BoostType) => ({ min: t.amounts[0], max: t.amounts[t.amounts.length - 1] * 5 });

export async function boostVideo(postId: string, kind: BoostKind, qty: number): Promise<{ coins: number; price: number; campaign_id?: number; goal?: number }> {
  const { data, error } = await supabase.rpc('app_9e1318caf6_boost_video', { p_post: postId, p_kind: kind, p_qty: qty });
  if (error) throw new Error(error.message);
  return data as { coins: number; price: number; campaign_id?: number; goal?: number };
}

/** A running purchase: `delivered` counts distinct viewers, so it never rises twice for the same person. */
export interface BoostProgress {
  campaign_id: number; post_id: string; kind: BoostKind;
  goal: number; delivered: number; remaining: number; pct: number;
  status: 'active' | 'completed' | 'expired';
}

/** The owner's own campaigns (migration 042). Progress is computed from the same rows that drive pinning. */
export async function fetchMyBoosts(): Promise<BoostProgress[]> {
  const { data, error } = await supabase.rpc('app_9e1318caf6_my_boosts');
  if (error) return []; // older backend: no overlay rather than a broken profile
  return (data ?? []) as BoostProgress[];
}

/** Active campaigns only, keyed by post: what the profile grid draws on top of each thumbnail. */
export function activeBoosts(campaigns: BoostProgress[]): Record<string, BoostProgress> {
  const out: Record<string, BoostProgress> = {};
  for (const c of campaigns) if (c.status === 'active' && c.post_id) out[c.post_id] = c;
  return out;
}

/** Opening someone's profile is the metric behind "profile views" boosts (server dedupes per viewer). */
export async function recordProfileView(userId: string): Promise<void> {
  if (!userId) return;
  try { await supabase.rpc('app_9e1318caf6_record_profile_view', { p_profile: userId }); } catch { /* best effort */ }
}
