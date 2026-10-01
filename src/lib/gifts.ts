/** Gift catalog — mirrors web app/frontend/src/lib/gifts.ts 1:1 (ids, emoji, names, prices, order). Prices are re-enforced by the send_gift RPC (011). */
export interface GiftItem { id: string; emoji: string; name: string; coins: number; price: number }
const RAW: Omit<GiftItem, 'price'>[] = [
  { id: 'rose', emoji: '🌹', name: 'Rose', coins: 10 },
  { id: 'icecream', emoji: '🍦', name: 'Ice Cream', coins: 20 },
  { id: 'beer', emoji: '🍺', name: 'Beer', coins: 30 },
  { id: 'perfume', emoji: '🌸', name: 'Perfume', coins: 50 },
  { id: 'bee', emoji: '🐝', name: 'Golden Bee', coins: 99 },
  { id: 'heart', emoji: '💖', name: 'Heart', coins: 15 },
  { id: 'coffee', emoji: '☕', name: 'Coffee', coins: 25 },
  { id: 'cake', emoji: '🎂', name: 'Cake', coins: 60 },
  { id: 'teddy', emoji: '🧸', name: 'Teddy Bear', coins: 80 },
  { id: 'fireworks', emoji: '🎆', name: 'Fireworks', coins: 150 },
  { id: 'diamond', emoji: '💎', name: 'Diamond', coins: 200 },
  { id: 'rocket', emoji: '🚀', name: 'Rocket', coins: 300 },
  { id: 'crown', emoji: '👑', name: 'Crown', coins: 500 },
  { id: 'castle', emoji: '🏰', name: 'Castle', coins: 1000 },
];
export const GIFTS: GiftItem[] = RAW.map((g) => ({ ...g, price: g.coins }));
/** Truncated compact count (web formatGiftCount): 999→999, 1999→1.9k, 1_000_000→1M. */
export function formatGiftCount(n: number): string {
  const t = (v: number) => (Math.floor(v * 10) / 10).toString();
  if (n >= 1_000_000) return `${t(n / 1_000_000)}M`;
  if (n >= 1_000) return `${t(n / 1_000)}k`;
  return String(n);
}
export const formatCoins = (n: number) => n.toLocaleString('en-US');
