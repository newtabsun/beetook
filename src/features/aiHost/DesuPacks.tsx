import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatCoins } from '../../lib/wallet';
import type { Desu } from './useDesu';

/** Shown when the free answers of the day are used up, or when the person asks for more. */
export function PacksCard({ d }: { d: Desu }) {
  const o = d.offer;
  if (!o) return null;
  if (o === 'guest') return (
    <View style={p.box} testID="desu-packs">
      <Text style={p.title}>Sign up for more answers</Text>
      <View style={p.row}><Btn label="Sign up" onPress={d.signUp} /><Btn label="Not now" quiet onPress={d.closeOffer} /></View>
    </View>
  );
  if (!o.packs.length) return null;
  const poor = o.packs.every((x) => x.coins > o.coins);
  return (
    <View style={p.box} testID="desu-packs">
      <Text style={p.title}>Get more answers</Text>
      <Text style={p.hint}>You have {formatCoins(o.coins)} coins. Answers never expire.</Text>
      {o.packs.map((x) => (
        <Pressable key={x.n} disabled={d.buying} onPress={() => void d.buyPack(x)} testID={`desu-pack-${x.n}`} accessibilityLabel={`${x.n} answers for ${x.coins} coins`} style={[p.pack, (x.coins > o.coins || d.buying) && { opacity: 0.55 }]}>
          <Text style={p.n}>{x.n} answers</Text><Text style={p.c}>🪙 {formatCoins(x.coins)}</Text>
        </Pressable>
      ))}
      {!o.vip && <Text style={p.hint}>VIP members get {o.daily_vip} free answers a day.</Text>}
      <View style={p.row}>{poor && <Btn label="Buy coins" onPress={d.toWallet} />}<Btn label="Not now" quiet onPress={d.closeOffer} /></View>
    </View>
  );
}
const Btn = ({ label, onPress, quiet }: { label: string; onPress: () => void; quiet?: boolean }) => (
  <Pressable onPress={onPress} style={[p.btn, quiet && p.quiet]}><Text style={[p.btnT, quiet && { color: '#fff' }]}>{label}</Text></Pressable>
);

const p = StyleSheet.create({
  box: { marginTop: 10, gap: 7, alignSelf: 'stretch' },
  title: { color: '#fff', fontSize: 14, fontWeight: '800' }, hint: { color: 'rgba(255,255,255,0.65)', fontSize: 12 },
  pack: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14, backgroundColor: 'rgba(251,191,36,0.14)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.45)', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11 },
  n: { color: '#fff', fontSize: 14, fontWeight: '700' }, c: { color: '#fde68a', fontSize: 14, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 8, marginTop: 3 },
  btn: { backgroundColor: '#f59e0b', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }, quiet: { backgroundColor: 'rgba(255,255,255,0.12)' }, btnT: { color: '#121214', fontSize: 13, fontWeight: '800' },
});
