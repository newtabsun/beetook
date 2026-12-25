// The one gift tray used by every gift entry point (feed, profile, live seats and the live gift box):
// filter on top, three gifts in a row that scroll, quantity and Send always visible at the bottom.
import { useMemo, useState } from 'react';
import { Image as ExpoImage } from 'expo-image';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GiftEmblem } from '../../components/GiftEmblem';
import { TIERS, formatCoins, formatGiftCount, giftPicture, useGiftCatalog, type GiftItem, type GiftTier } from '../../lib/gifts';
import { colors } from '../../theme';

type Filter = 0 | GiftTier;
const QTY = [1, 5, 10, 50, 99];

export function GiftTray({ onSend, coins, busy, onRecharge, height = 300 }: {
  onSend: (gift: GiftItem, qty: number) => void; coins?: number | null; busy?: boolean; onRecharge?: () => void; height?: number;
}) {
  const { gifts, loading, reload } = useGiftCatalog();
  const [filter, setFilter] = useState<Filter>(0); const [id, setId] = useState<string | null>(null); const [qty, setQty] = useState(1);
  const tiers = useMemo(() => ([1, 2, 3, 4, 5] as GiftTier[]).filter((t) => gifts.some((x) => x.tier === t)), [gifts]);
  const list = useMemo(() => (filter ? gifts.filter((x) => x.tier === filter) : gifts), [gifts, filter]);
  if (!gifts.length) {
    return loading
      ? <ActivityIndicator color={colors.primary} style={{ paddingVertical: 24 }} />
      : <Pressable accessibilityLabel="Reload gifts" onPress={reload} style={{ paddingVertical: 24, alignItems: 'center' }}><Text style={{ color: 'rgba(255,255,255,0.7)' }}>Could not load gifts · tap to retry</Text></Pressable>;
  }
  const g = gifts.find((x) => x.id === id); const total = g ? g.coins * qty : 0; const short = !!g && coins !== null && coins !== undefined && total > coins;
  return (
    <View style={{ gap: 10, flexShrink: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 6 }}>
        {([0, ...tiers] as Filter[]).map((f) => (
          <Pressable key={f} testID={`gift-filter-${f}`} accessibilityRole="tab" accessibilityState={{ selected: filter === f }} onPress={() => setFilter(f)} style={[t.chip, filter === f && t.chipOn]}>
            <Text style={[t.chipT, filter === f && { color: '#000' }]}>{f ? TIERS[f].label : 'All'}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView key={filter} style={{ maxHeight: height, flexShrink: 1 }} showsVerticalScrollIndicator={false} nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={t.grid}>
        {list.map((x) => {
          const on = id === x.id;
          return (
            <Pressable key={x.id} testID={`gift-${x.id}`} accessibilityLabel={`${x.name} ${x.coins} coins`} accessibilityState={{ selected: on }} onPress={() => { if (!on) setQty(1); setId(x.id); if (x.art && x.tier >= 3) void ExpoImage.prefetch(giftPicture(x.art, 'l'), 'memory-disk'); }}
              style={[t.card, on && { borderColor: TIERS[x.tier].c1, backgroundColor: 'rgba(255,255,255,0.15)' }]}>
              <View style={{ transform: [{ scale: on ? 1.08 : 1 }] }}><GiftEmblem gift={x} size={x.art ? 70 : 56} wide={1.35} /></View>
              <Text numberOfLines={1} style={t.name}>{x.name}</Text>
              <Text style={t.price}>🪙 {formatGiftCount(x.coins)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'space-between' }}>
        {QTY.map((q) => (
          <Pressable key={q} testID={`gift-qty-${q}`} accessibilityLabel={`Quantity ${q}`} accessibilityState={{ selected: qty === q }} disabled={!g} onPress={() => setQty(q)} style={[t.qty, qty === q && !!g && t.qtyOn, !g && { opacity: 0.4 }]}>
            <Text style={[t.chipT, { fontSize: 13 }]}>×{q}</Text>
          </Pressable>
        ))}
      </View>
      {short && <Text style={{ color: '#F87171', fontSize: 12, textAlign: 'center' }}>You need 🪙 {formatCoins(total - (coins ?? 0))} more.</Text>}
      {short && onRecharge
        ? <Pressable style={t.send} onPress={onRecharge}><Text style={t.sendT}>Recharge</Text></Pressable>
        : (
          <Pressable testID="gift-send" accessibilityLabel="Send gift" disabled={busy || !g || short} style={[t.send, { opacity: g && !busy && !short ? 1 : 0.4 }]} onPress={() => { if (g) onSend(g, qty); }}>
            {busy ? <ActivityIndicator color="#000" /> : <Text numberOfLines={1} style={t.sendT}>{g ? `Send ${g.name}${qty > 1 ? ` ×${qty}` : ''} · 🪙 ${formatCoins(total)}` : 'Select a gift'}</Text>}
          </Pressable>
        )}
    </View>
  );
}

const t = StyleSheet.create({
  chip: { height: 32, borderRadius: 16, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  chipOn: { backgroundColor: '#FFA500' },
  chipT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { flexBasis: '30%', flexGrow: 1, maxWidth: '32%', height: 122, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.05)' },
  name: { color: '#fff', fontSize: 12, fontWeight: '700' },
  price: { color: '#FFD36B', fontSize: 11, fontWeight: '800' },
  qty: { flex: 1, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.1)' },
  qtyOn: { borderColor: '#FFA500', backgroundColor: 'rgba(255,165,0,0.2)' },
  send: { minHeight: 48, borderRadius: 24, paddingHorizontal: 16, backgroundColor: '#FFA500', alignItems: 'center', justifyContent: 'center' },
  sendT: { color: '#000', fontSize: 15, fontWeight: '900' },
});
