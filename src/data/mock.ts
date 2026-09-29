// Ported from app/frontend/src/data/mock.ts (no backend this round).
import type { ImageSourcePropType } from 'react-native';

const IMG = {
  dance: require('../../assets/live/feed-street-dance-night.jpg'),
  injera: require('../../assets/live/feed-injera-food-platter.jpg'),
  fashion: require('../../assets/live/feed-streetwear-fashion.jpg'),
  dj: require('../../assets/live/feed-club-dj-crowd.jpg'),
  cooking: require('../../assets/live/live-cooking-show-kitchen.jpg'),
};

export interface Comment { id: string; user: string; text: string; likes: number; time: string }

export interface Video {
  id: string;
  poster: ImageSourcePropType | { uri: string };
  images?: string[];
  user: string;
  handle: string;
  verified: boolean;
  caption: string;
  tags: string[];
  music: string;
  likes: number;
  comments: Comment[];
  shares: number;
  saves: number;
  views: string;
  avatarColor: string;
}

export interface LiveRoom {
  id: string; host: string; handle: string; title: string; category: string;
  viewers: number; poster: ImageSourcePropType; avatarColor: string; featured?: boolean;
}

export const videos: Video[] = [
  { id: 'v1', poster: IMG.dance, user: 'Mahlet Dan', handle: '@mahlet.dance', verified: true,
    caption: 'Night spin challenge 💃 who’s next? Addis streets never sleep', tags: ['#beetookdance', '#addisnight', '#fyp'],
    music: 'Eskista Riddim — DJ Moe', likes: 84200, shares: 3120, saves: 12400, views: '1.2M', avatarColor: '#FF6B9D',
    comments: [
      { id: 'c1', user: 'sara_k', text: 'That spin at 0:06 🔥🔥', likes: 231, time: '2h' },
      { id: 'c2', user: 'abdi.moves', text: 'Teach me this!!', likes: 87, time: '4h' },
      { id: 'c3', user: 'liya.gram', text: 'Addis represent 🇪🇹', likes: 45, time: '6h' },
    ] },
  { id: 'v2', poster: IMG.injera, user: 'Ayele Eats', handle: '@ayle.eats', verified: true,
    caption: 'The perfect doro platter — recipe in comments 🍲', tags: ['#beetookeats', '#injera', '#foodreels'],
    music: 'Kitchen Vibes — Selam Beats', likes: 52900, shares: 8900, saves: 23100, views: '876K', avatarColor: '#4ECDC4',
    comments: [
      { id: 'c1', user: 'hanna.b', text: 'Saving this for Friday 😍', likes: 120, time: '1h' },
      { id: 'c2', user: 'chef_tom', text: 'That berbere color though', likes: 64, time: '3h' },
    ] },
  { id: 'v3', poster: IMG.fashion, user: 'Zara Style', handle: '@zara.style', verified: false,
    caption: 'Oversized fit check — local designers only 🧵', tags: ['#streetwear', '#ethiopianfashion', '#fitcheck'],
    music: 'Runway — Kality Club', likes: 39800, shares: 1450, saves: 9800, views: '654K', avatarColor: '#FFD93D',
    comments: [
      { id: 'c1', user: 'miki_wear', text: 'Where’s the jacket from??', likes: 41, time: '5h' },
      { id: 'c2', user: 'daniel.f', text: 'Local designers rising 📈', likes: 96, time: '7h' },
    ] },
  { id: 'v4', poster: IMG.dj, user: 'DJ Moe', handle: '@dj.moe', verified: true,
    caption: 'Friday set at the Bole warehouse — 4K full mix on my profile', tags: ['#addisnightlife', '#dj', '#eskista'],
    music: 'Tele Amole (Remix) — DJ Moe', likes: 128000, shares: 21000, saves: 44200, views: '3.1M', avatarColor: '#B388FF',
    comments: [
      { id: 'c1', user: 'natnael.g', text: 'I was in that crowd!! Crazy night', likes: 512, time: '8h' },
      { id: 'c2', user: 'yerus', text: 'The drop at 1:12 🤯', likes: 203, time: '10h' },
    ] },
  { id: 'v5', poster: IMG.cooking, user: 'Chef Rahel', handle: '@chef.rahel', verified: true,
    caption: 'Live cooking replay — 30 min shiro, zero stress 👩‍🍳', tags: ['#livecooking', '#shiro', '#beetooklive'],
    music: 'Original audio — Chef Rahel', likes: 61700, shares: 4300, saves: 18700, views: '998K', avatarColor: '#FF8A65',
    comments: [
      { id: 'c1', user: 'marta.h', text: 'Made this today, it worked!!', likes: 88, time: '12h' },
      { id: 'c2', user: 'girma_cooks', text: 'Queen of shiro 👑', likes: 140, time: '1d' },
    ] },
];

export const liveRooms: LiveRoom[] = [
  { id: 'l1', host: 'Chef Rahel', handle: '@chef.rahel', title: 'Midnight shiro lab 👩‍🍳 ask me anything', category: 'Food', viewers: 12480, poster: IMG.cooking, avatarColor: '#FF8A65', featured: true },
  { id: 'l2', host: 'DJ Moe', handle: '@dj.moe', title: 'Warehouse warm-up set 🔊', category: 'Music', viewers: 8930, poster: IMG.dj, avatarColor: '#B388FF' },
  { id: 'l3', host: 'Mahlet Dan', handle: '@mahlet.dance', title: 'Dance practice — learn the spin 💃', category: 'Dance', viewers: 4210, poster: IMG.dance, avatarColor: '#FF6B9D' },
  { id: 'l4', host: 'Zara Style', handle: '@zara.style', title: 'Thrift haul + fit styling 🧵', category: 'Fashion', viewers: 2870, poster: IMG.fashion, avatarColor: '#FFD93D' },
  { id: 'l5', host: 'Ayele Eats', handle: '@ayle.eats', title: 'Street food tour — Piazza at night 🌙', category: 'Food', viewers: 6120, poster: IMG.injera, avatarColor: '#4ECDC4' },
];

export const liveCategories = ['All', 'Music', 'Food', 'Dance', 'Fashion', 'Talk', 'Gaming'];

export const LIVE_GAMES = [
  { name: 'Front War', icon: '⚔️' }, { name: 'Car Racing', icon: '🏎️' }, { name: 'Motor Racing', icon: '🏍️' },
  { name: 'Marathon', icon: '🏃' }, { name: 'Boxing Match', icon: '🥊' }, { name: 'Shootout', icon: '🎯' },
  { name: 'Number Spin', icon: '🎰' }, { name: 'Fast Tap', icon: '👆' }, { name: 'Gift Bomb', icon: '💣' },
];

export function formatNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
