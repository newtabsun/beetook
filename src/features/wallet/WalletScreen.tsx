// Wallet UI (port of WalletView): balance, recharge packs (ETB/USD), transaction filters.
// Payments are NOT implemented — recharge/withdraw show an explicit notice (owner approval pending, D-05/D-06).
import { useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COINS_PER_ETB_RATE, ETB_PER_USD, RECHARGE_PRICES, TXN_CATEGORY_LABEL, USD_PRICES, walletSeed, type TxnCategory } from '../../data/account';
import { formatCoins, useWallet } from '../../lib/wallet';
import { colors } from '../../theme';

const notReady = () => Alert.alert('ክፍያ ገና አልተከፈተም', 'Recharge/withdraw ከባለቤት ማጽደቅና ከserver-side ክፍያ በኋላ ይሠራል።');

export function WalletScreen({ onBack }: { onBack: () => void }) {
  const { coins } = useWallet();
  const [cur, setCur] = useState<'ETB' | 'USD'>('ETB');
  const [filter, setFilter] = useState<TxnCategory | 'all'>('all');
  const packs = (cur === 'ETB' ? RECHARGE_PRICES : USD_PRICES).map((price) => ({
    price, coins: cur === 'ETB' ? price * COINS_PER_ETB_RATE : price * ETB_PER_USD * COINS_PER_ETB_RATE,
  }));
  const txns = walletSeed.transactions.filter((t) => filter === 'all' || t.category === filter);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
      <View style={s.head}><Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable><Text style={s.h}>Wallet</Text><View style={{ width: 20 }} /></View>
      <View style={s.card}>
        <Text style={s.muted}>Coin balance</Text>
        <Text style={s.big}>🪙 {formatCoins(coins)}</Text>
        <View style={{ flexDirection: 'row', gap: 20 }}>
          <Text style={s.muted}>Earnings {formatCoins(walletSeed.earnings)} ETB</Text>
          <Text style={s.muted}>Pending {formatCoins(walletSeed.pending)} ETB</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Pressable style={[s.btn, { flex: 1 }]} onPress={notReady}><Text style={s.btnT}>Recharge</Text></Pressable>
          <Pressable style={[s.outline, { flex: 1 }]} onPress={notReady}><Text style={s.outlineT}>Withdraw</Text></Pressable>
        </View>
      </View>
      <View style={s.row}>
        {(['ETB', 'USD'] as const).map((c) => (
          <Pressable key={c} onPress={() => setCur(c)} style={[s.chip, cur === c && s.on]}><Text style={[s.chipT, cur === c && s.onT]}>{c}</Text></Pressable>
        ))}
      </View>
      <FlatList scrollEnabled={false} data={packs} numColumns={3} keyExtractor={(p) => String(p.price)}
        renderItem={({ item }) => (
          <Pressable style={s.pack} onPress={notReady}>
            <Text style={s.packC}>🪙 {formatCoins(item.coins)}</Text>
            <Text style={s.muted}>{cur === 'ETB' ? `${formatCoins(item.price)} ETB` : `$${item.price}`}</Text>
          </Pressable>
        )} />
      <Text style={s.h}>Transactions</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {(['all', ...Object.keys(TXN_CATEGORY_LABEL)] as (TxnCategory | 'all')[]).map((c) => (
          <Pressable key={c} onPress={() => setFilter(c)} style={[s.chip, filter === c && s.on]}>
            <Text style={[s.chipT, filter === c && s.onT]}>{c === 'all' ? 'All' : TXN_CATEGORY_LABEL[c]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {txns.map((t) => (
        <View key={t.id} style={s.txn}>
          <View style={{ flex: 1 }}><Text style={s.txnT}>{t.title}</Text><Text style={s.muted}>{t.sub} · {t.time}</Text></View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: t.kind === 'in' ? '#22C55E' : '#fff', fontWeight: '800' }}>{t.kind === 'in' ? '+' : '−'}{formatCoins(t.amount)}</Text>
            <Text style={[s.muted, t.status === 'failed' && { color: '#E53935' }, t.status === 'pending' && { color: colors.primary }]}>{t.status}</Text>
          </View>
        </View>
      ))}
      {!txns.length && <Text style={[s.muted, { textAlign: 'center' }]}>No transactions</Text>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h: { color: '#fff', fontWeight: '900', fontSize: 18 },
  card: { backgroundColor: '#1a1a1a', borderRadius: 18, padding: 16, gap: 6, borderWidth: 1, borderColor: 'rgba(255,165,0,0.3)' },
  big: { color: colors.primary, fontSize: 30, fontWeight: '900' },
  muted: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  btn: { backgroundColor: colors.primary, borderRadius: 99, padding: 12, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', borderRadius: 99, padding: 12, alignItems: 'center' },
  outlineT: { color: '#fff', fontWeight: '800' },
  row: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipT: { color: '#fff', fontWeight: '700', fontSize: 12 },
  on: { backgroundColor: colors.primary },
  onT: { color: '#000' },
  pack: { flex: 1 / 3, margin: 4, padding: 10, borderRadius: 12, backgroundColor: '#1a1a1a', alignItems: 'center', gap: 2 },
  packC: { color: '#fff', fontWeight: '800', fontSize: 12 },
  txn: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  txnT: { color: '#fff', fontWeight: '700' },
});
