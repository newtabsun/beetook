// Live stickers: five text-label looks, plus the host's saved sticker kit (reused by every next live).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { TextStyle, ViewStyle } from 'react-native';
import type { LiveSticker } from '../../lib/api';

export interface TextLook { name: string; box: ViewStyle; text: TextStyle }
const base: ViewStyle = { paddingHorizontal: 14, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 };

export const TEXT_LOOKS: TextLook[] = [
  { name: 'Sunset', box: { ...base, backgroundColor: '#FF7A18', borderRadius: 14, borderWidth: 2, borderColor: '#FFD08A' }, text: { color: '#fff' } },
  { name: 'Candy', box: { ...base, backgroundColor: '#FF2D87', borderRadius: 999, paddingHorizontal: 20, borderWidth: 2, borderColor: '#fff' }, text: { color: '#fff' } },
  { name: 'Ocean', box: { ...base, backgroundColor: '#0EA5E9', borderRadius: 6, borderBottomWidth: 5, borderBottomColor: '#075985' }, text: { color: '#fff' } },
  { name: 'Gold', box: { ...base, backgroundColor: '#FFD400', borderRadius: 10, borderWidth: 3, borderColor: '#111' }, text: { color: '#111' } },
  { name: 'Night', box: { ...base, backgroundColor: 'rgba(10,10,20,0.92)', borderRadius: 12, borderWidth: 2, borderColor: '#FFA500' }, text: { color: '#FFA500' } },
];

export const isImageSticker = (s: LiveSticker) => s.kind === 'image';
export const findTextSticker = (l: LiveSticker[]) => l.find((s) => !isImageSticker(s));
export const findImageSticker = (l: LiveSticker[]) => l.find(isImageSticker);

const KEY = 'live_stickers_v1';
export async function loadStickerKit(): Promise<LiveSticker[]> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as LiveSticker[];
    return Array.isArray(v) ? v.filter((s) => s && typeof s.x === 'number' && typeof s.y === 'number') : [];
  } catch { return []; }
}
export function saveStickerKit(list: LiveSticker[]) {
  void AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => undefined);
}
