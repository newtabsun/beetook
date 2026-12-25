// Only in the emulator check (EXPO_PUBLIC_GIFT_TEST=1): the real gift animations over a plain page, one after the other.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { playGift } from '../../lib/giftFx';
import type { GiftItem } from '../../lib/gifts';
import { GiftFxHost } from './GiftFxHost';

const g = (id: string, name: string, coins: number, tier: 1 | 2 | 3, art: GiftItem['art']): GiftItem => ({ id, name, emoji: '🎁', coins, price: coins, tier, sort_order: 0, active: true, art });
const LIST = [
  g('football', 'Football', 200, 2, { src: 'football_1', r: 1.005, fx: 'roll' }),
  g('the_king', 'The King', 2870, 3, { src: 'the_king_1', r: 0.934, fx: 'royal', glow: '#FFBD71', ribbon: [0.5, 0.81, 0.44, -5] }),
  g('royal_lion', 'Royal Lion', 4000, 3, { src: 'royal_lion_1', r: 1.701, fx: 'royal', video: true }),
  g('broken', 'Broken Video', 4000, 3, { src: 'my_diamond_1', r: 0.673, fx: 'frost', video: true }),
];
export function GiftTest() {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return (
    <View style={{ flex: 1, backgroundColor: '#24507a' }}>
      <View style={[StyleSheet.absoluteFill, { left: '50%', backgroundColor: '#d9cfc4' }]} />
      <Text style={{ marginTop: 60, fontSize: 26, color: '#fff' }}>Page alive {n}</Text>
      {LIST.map((x) => <Pressable key={x.id} onPress={() => { console.log(`send ${x.id}`); playGift({ gift: x, qty: 1, from: 'Hana', to: 'Selam' }); }}><Text style={{ fontSize: 24, color: '#fff', padding: 8 }}>{x.name}</Text></Pressable>)}
      <GiftFxHost />
    </View>
  );
}
