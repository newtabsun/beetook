// The one gift tray used by every gift entry point (feed, profile, live seats and the live gift box):
// filter and sound switch on top, three gifts in a row that scroll, quantity and Send always visible at the bottom.
import { useMemo, useState, type ReactNode } from 'react';
import { Image as ExpoImage } from 'expo-image';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GiftEmblem } from '../../components/GiftEmblem';
import { TIERS, formatCoins, formatGiftCount, giftPicture, useGiftCatalog, type GiftItem } from '../../lib/gifts';
import { Icon } from '../../components/Icons';
import { colors } from '../../theme';
import { useGiftReady } from './giftFile';
import { giftSoundOff, setGiftSoundOff } from './giftSoundRules';

/** Filters by price, close enough to each other that no list gets endless. */
const FILTERS: { k: string; label: string; from: number; to: number }[] = [
  { k: 'all', label: 'All', from: 0, to: Infinity }, { k: 'basic', label: 'Basic', from: 0, to: 99 }, { k: 'popular', label: 'Popular', from: 100, to: 500 }, { k: 'premium', label: 'Premium', from: 501, to: 1000 },
  { k: 'super', label: 'Super', from: 1001, to: 2000 }, { k: 'royal', label: 'Royal', from: 2001, to: 5999 }, { k: 'elite', label: 'Elite', from: 6000, to: 30000 }, { k: 'legendary', label: 'Legendary', from: 30001, to: Infinity },
];
const QTY = [1, 5, 10, 50, 99];

const ROW = 122; const ROW_GAP = 10;
/** Three gifts in a row. Rows appear shortly before they scroll into view, so pictures load only when needed. This is not a
 *  FlatList on purpose: opened from the feed (itself a list) a FlatList turns into a plain box that neither scrolls nor keeps its gaps. */
function GiftRows({ list, height, render }: { list: GiftItem[]; height: number; render: (x: GiftItem) => ReactNode }) {
  const total = Math.ceil(list.length / 3); const until = (y: number) => Math.ceil((y + height * 2) / (ROW + ROW_GAP)) + 1;
  const [rows, setRows] = useState(() => until(0));
  return (
    <ScrollView testID="gift-list" style={{ height, flexGrow: 0, flexShrink: 1 }} showsVerticalScrollIndicator={false} nestedScrollEnabled keyboardShouldPersistTaps="handled" scrollEventThrottle={32}
      onScroll={(e) => { const n = until(e.nativeEvent.contentOffset.y); if (n > rows) setRows(n + 2); }} contentContainerStyle={{ gap: ROW_GAP, minHeight: total * (ROW + ROW_GAP) - ROW_GAP }}>
      {Array.from({ length: Math.min(rows, total) }, (_, i) => <View key={i} style={{ flexDirection: 'row', gap: 8, height: ROW }}>{list.slice(i * 3, i * 3 + 3).map(render)}</View>)}
    </ScrollView>
  );
}

export function GiftTray({ onSend, coins, busy, onRecharge, height = 300 }: {
  onSend: (gift: GiftItem, qty: number) => void; coins?: number | null; busy?: boolean; onRecharge?: () => void; height?: number;
}) {
  const { gifts, loading, reload } = useGiftCatalog();
  const [filter, setFilter] = useState('all'); const [id, setId] = useState<string | null>(null); const [qty, setQty] = useState(1);
  const [mute, setMute] = useState(giftSoundOff);
  const tabs = useMemo(() => FILTERS.filter((f) => gifts.some((x) => x.coins >= f.from && x.coins <= f.to)), [gifts]);
  const list = useMemo(() => { const f = FILTERS.find((x) => x.k === filter)!; return gifts.filter((x) => x.coins >= f.from && x.coins <= f.to); }, [gifts, filter]);
  const film = useGiftReady(gifts.find((x) => x.id === id)?.art); // a gift with a film can be sent once the film is here
  if (!gifts.length) {
    return loading
      ? <ActivityIndicator color={colors.primary} style={{ paddingVertical: 24 }} />
      : <Pressable accessibilityLabel="Reload gifts" onPress={reload} style={{ paddingVertical: 24, alignItems: 'center' }}><Text style={{ color: 'rgba(255,255,255,0.7)' }}>Could not load gifts · tap to retry</Text></Pressable>;
  }
  const g = gifts.find((x) => x.id === id); const total = g ? g.coins * qty : 0; const short = !!g && coins !== null && coins !== undefined && total > coins;
  return (
    <View style={{ gap: 10, flexShrink: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 6 }}>
          {tabs.map((f) => (
            <Pressable key={f.k} testID={`gift-filter-${f.k}`} accessibilityRole="tab" accessibilityState={{ selected: filter === f.k }} onPress={() => setFilter(f.k)} style={[t.chip, filter === f.k && t.chipOn]}>
              <Text style={[t.chipT, filter === f.k && { color: '#000' }]}>{f.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable testID="gift-sound" accessibilityRole="switch" accessibilityLabel="Gift sounds" accessibilityState={{ checked: !mute }} hitSlop={6} onPress={() => { setGiftSoundOff(!mute); setMute(!mute); }} style={t.sound}>
          <Icon name="volume" size={17} color={mute ? 'rgba(255,255,255,0.35)' : '#FFA500'} />
          {mute && <View style={t.slash} />}
        </Pressable>
      </View>
      <GiftRows key={filter} list={list} height={height} render={(x) => {
          const on = id === x.id;
          return (
            <Pressable key={x.id} testID={`gift-${x.id}`} accessibilityLabel={`${x.name} ${x.coins} coins`} accessibilityState={{ selected: on }} onPress={() => { if (!on) setQty(1); setId(x.id); if (x.art && !x.art.video && x.tier >= 3) void ExpoImage.prefetch(giftPicture(x.art, 'l'), 'memory-disk'); }}
              style={[t.card, on && { borderColor: TIERS[x.tier].c1, backgroundColor: 'rgba(255,255,255,0.15)' }]}>
              <View style={{ transform: [{ scale: on ? 1.08 : 1 }] }}><GiftEmblem gift={x} size={x.art ? 70 : 56} wide={1.35} /></View>
              <Text numberOfLines={1} style={t.name}>{x.name}</Text>
              <Text style={t.price}>🪙 {x.coins < 10000 ? formatCoins(x.coins) : formatGiftCount(x.coins)}</Text>
            </Pressable>
          );
        }} />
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
          <Pressable testID="gift-send" accessibilityLabel="Send gift" disabled={busy || !g || short || !film.ready} style={[t.send, { opacity: g && !busy && !short ? 1 : 0.4 }, !film.ready && { backgroundColor: '#7A5A1E', overflow: 'hidden' }]} onPress={() => { if (g) onSend(g, qty); }}>
            {!film.ready && <View testID="gift-loading" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round(film.part * 100)}%`, backgroundColor: '#FFA500' }} />}
            {busy ? <ActivityIndicator color="#000" /> : !film.ready && g ? <Text numberOfLines={1} style={[t.sendT, { color: '#fff' }]}>Getting {g.name} ready · {Math.round(film.part * 100)}%</Text> : <Text numberOfLines={1} style={t.sendT}>{g ? `Send ${g.name}${qty > 1 ? ` ×${qty}` : ''} · 🪙 ${formatCoins(total)}` : 'Select a gift'}</Text>}
          </Pressable>
        )}
    </View>
  );
}

const t = StyleSheet.create({
  chip: { height: 32, borderRadius: 16, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  chipOn: { backgroundColor: '#FFA500' },
  chipT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  sound: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  slash: { position: 'absolute', width: 22, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.7)', transform: [{ rotate: '-45deg' }] },
  card: { width: '31.5%', height: ROW, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.05)' },
  name: { color: '#fff', fontSize: 12, fontWeight: '700' },
  price: { color: '#FFD36B', fontSize: 11, fontWeight: '800' },
  qty: { flex: 1, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.1)' },
  qtyOn: { borderColor: '#FFA500', backgroundColor: 'rgba(255,165,0,0.2)' },
  send: { minHeight: 48, borderRadius: 24, paddingHorizontal: 16, backgroundColor: '#FFA500', alignItems: 'center', justifyContent: 'center' },
  sendT: { color: '#000', fontSize: 15, fontWeight: '900' },
});
