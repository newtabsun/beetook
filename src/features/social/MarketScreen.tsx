// Marketplace UI (port of components/market): category filter + listing detail. Checkout not implemented (no payments yet).
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { s } from './GroupsScreen';

const CATS = ['All', 'Fashion', 'Electronics', 'Food', 'Services'] as const;
const ITEMS = [
  { id: 'i1', title: 'Habesha kemis', cat: 'Fashion', price: 4500, seller: '@zara.style' },
  { id: 'i2', title: 'Ring light 18"', cat: 'Electronics', price: 3200, seller: '@dj.moe' },
  { id: 'i3', title: 'Homemade berbere 1kg', cat: 'Food', price: 650, seller: '@chef.rahel' },
  { id: 'i4', title: 'Reel editing (per video)', cat: 'Services', price: 800, seller: '@mahlet.dance' },
  { id: 'i5', title: 'Wireless mic set', cat: 'Electronics', price: 5400, seller: '@abdi.moves' },
];

export function MarketScreen({ onBack }: { onBack: () => void }) {
  const [cat, setCat] = useState<(typeof CATS)[number]>('All');
  const items = ITEMS.filter((i) => cat === 'All' || i.cat === cat);
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <View style={s.head}><Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable><Text style={s.h}>Market</Text><View style={{ width: 20 }} /></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {CATS.map((c) => (
          <Pressable key={c} onPress={() => setCat(c)} style={cat === c ? s.btn : s.outline}><Text style={cat === c ? s.btnT : s.outlineT}>{c}</Text></Pressable>
        ))}
      </View>
      {items.map((i) => (
        <Pressable key={i.id} style={s.row} onPress={() => Alert.alert(i.title, `${i.price.toLocaleString('en-US')} ETB · ${i.seller}\n\nግዢ ከክፍያ ማጽደቅ በኋላ ይከፈታል።`)}>
          <View style={{ flex: 1 }}><Text style={s.name}>{i.title}</Text><Text style={s.muted}>{i.cat} · {i.seller}</Text></View>
          <Text style={{ color: '#FFA500', fontWeight: '900' }}>{i.price.toLocaleString('en-US')} ETB</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
