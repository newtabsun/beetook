// Ported from app/frontend/src/data/mock.ts (wallet + inbox sections).
export type TxnCategory = 'recharge' | 'withdraw' | 'boost' | 'gift_sent' | 'gift_received' | 'vip' | 'market';
export const TXN_CATEGORY_LABEL: Record<TxnCategory, string> = {
  vip: 'VIP', market: 'Marketplace', recharge: 'Recharge', withdraw: 'Withdraw', boost: 'Boost video',
  gift_sent: 'Send gift', gift_received: 'Receive gift',
};
export interface Txn {
  id: string; kind: 'in' | 'out'; category: TxnCategory; title: string; sub: string; amount: number; time: string;
  status: 'completed' | 'pending' | 'failed';
}
export const walletSeed = {
  earnings: 8460,
  pending: 1250,
  transactions: [
    { id: 't1', kind: 'in', category: 'gift_received', title: 'Gift received', sub: 'Live room · DJ Moe', amount: 92500, time: 'Today, 09:14', status: 'completed' },
    { id: 't2', kind: 'in', category: 'recharge', title: 'Recharge', sub: 'telebirr •••• 3344', amount: 50000, time: 'Yesterday, 20:02', status: 'completed' },
    { id: 't3', kind: 'out', category: 'withdraw', title: 'Withdraw', sub: 'CBE •••• 7781', amount: 125000, time: 'Yesterday, 11:38', status: 'pending' },
    { id: 't4', kind: 'out', category: 'gift_sent', title: 'Send gift', sub: 'Golden Bee → chef.rahel', amount: 16000, time: 'Sat, 21:05', status: 'completed' },
    { id: 't5', kind: 'in', category: 'gift_received', title: 'Gift received', sub: 'Weekly top-100 supporters', amount: 30000, time: 'Fri, 08:00', status: 'completed' },
    { id: 't6', kind: 'in', category: 'recharge', title: 'Recharge', sub: 'Visa •••• 1092', amount: 25000, time: 'Thu, 18:47', status: 'completed' },
    { id: 't7', kind: 'out', category: 'withdraw', title: 'Withdraw', sub: 'telebirr •••• 3344', amount: 60000, time: 'Wed, 10:12', status: 'completed' },
    { id: 't8', kind: 'out', category: 'boost', title: 'Boost video', sub: '3 reels promotion', amount: 22500, time: 'Tue, 16:30', status: 'failed' },
  ] as Txn[],
};
export const COINS_PER_ETB_RATE = 10;
export const ETB_PER_USD = 160;
export const RECHARGE_PRICES = [150, 300, 500, 1000, 1500, 3000, 5000, 7000, 10000, 15000, 20000, 25000, 30000, 40000, 50000, 70000, 100000, 150000, 200000, 250000];
export const USD_PRICES = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 750, 1000];

export interface ChatMessage { id: string; from: 'me' | 'them'; text: string; time: string }
export interface Chat { id: string; name: string; handle: string; avatarColor: string; last: string; time: string; unread: number; messages: ChatMessage[] }
export const chats: Chat[] = [
  { id: 'ch1', name: 'Mahlet Dan', handle: '@mahlet.dance', avatarColor: '#FF6B9D', last: 'Let’s collab on the spin challenge!', time: '2m', unread: 2,
    messages: [
      { id: 'm1', from: 'them', text: 'Hey! Loved your last reel 🔥', time: '10:02' },
      { id: 'm2', from: 'me', text: 'Thank you!! Your night dance blew up btw', time: '10:04' },
      { id: 'm3', from: 'them', text: 'Let’s collab on the spin challenge!', time: '10:05' },
    ] },
  { id: 'ch2', name: 'DJ Moe', handle: '@dj.moe', avatarColor: '#B388FF', last: 'Sending the 4K mix tonight 🎧', time: '1h', unread: 1,
    messages: [
      { id: 'm1', from: 'me', text: 'Can I use 30s of the set for a teaser?', time: '09:12' },
      { id: 'm2', from: 'them', text: 'Sending the 4K mix tonight 🎧', time: '09:15' },
    ] },
  { id: 'ch3', name: 'Chef Rahel', handle: '@chef.rahel', avatarColor: '#FF8A65', last: 'The shiro episode was fun 🙌', time: '3h', unread: 0,
    messages: [{ id: 'm1', from: 'them', text: 'The shiro episode was fun 🙌', time: '07:40' }] },
  { id: 'ch4', name: 'Zara Style', handle: '@zara.style', avatarColor: '#FFD93D', last: 'You: sounds perfect, see you Friday', time: '1d', unread: 0,
    messages: [
      { id: 'm1', from: 'them', text: 'Fit shoot Friday at Bole?', time: 'Yesterday' },
      { id: 'm2', from: 'me', text: 'sounds perfect, see you Friday', time: 'Yesterday' },
    ] },
];
export const notifications = [
  { id: 'n1', user: 'DJ Moe', text: 'and 2,481 others liked your reel', time: '5m', read: false },
  { id: 'n2', user: 'mahlet.dance', text: 'started following you', time: '22m', read: false },
  { id: 'n3', user: 'sara_k', text: 'commented: “this edit is insane 😮”', time: '1h', read: false },
  { id: 'n4', user: 'chef.rahel', text: 'mentioned you in a live chat', time: '4h', read: true },
  { id: 'n5', user: 'Bee Took', text: 'Your reel hit 100K views — keep going! 🐝', time: '8h', read: true },
  { id: 'n6', user: 'abdi.moves', text: 'liked your comment', time: '1d', read: true },
];
