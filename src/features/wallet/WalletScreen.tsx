import { notify } from '../../lib/notify';
// Wallet: server-owned balance + wager history. Recharge/withdraw are not enabled (no payment provider).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchWagers, type Wager } from '../../lib/api';
import { formatCoins, useWallet } from '../../lib/wallet';
import { colors } from '../../theme';
import { Icon } from '../../components/Icons';

const notReady = () => notify('Payments not available yet', 'Recharge/withdraw will work once a payment provider is connected.');

export function WalletScreen({ onBack }: { onBack: () => void }) {
  const { coins, refresh, error } = useWallet();
  const [txns, setTxns] = useState<Wager[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { try { setTxns(await fetchWagers()); } catch { setTxns([]); } }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 14 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary} onRefresh={async () => { setRefreshing(true); await Promise.all([refresh(), load()]); setRefreshing(false); }} />}>
      <View style={s.head}><Pressable accessibilityLabel="Back" onPress={onBack} hitSlop={10}><Icon name="back" size={24} /></Pressable><Text style={s.h}>Wallet</Text><View style={{ width: 20 }} /></View>
      <View style={s.card}>
        <Text style={s.muted}>Coin balance</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="coin" size={30} color={colors.primary} /><Text style={s.big}>{coins === null ? '…' : formatCoins(coins)}</Text></View>
        {!!error && <Text style={{ color: '#E53935' }}>{error}</Text>}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Pressable style={[s.btn, { flex: 1 }]} onPress={notReady}><Text style={s.btnT}>Recharge</Text></Pressable>
          <Pressable style={[s.outline, { flex: 1 }]} onPress={notReady}><Text style={s.outlineT}>Withdraw</Text></Pressable>
        </View>
      </View>
      <Text style={s.h}>Game history</Text>
      {txns === null ? <ActivityIndicator color={colors.primary} /> : txns.map((t) => (
        <View key={t.id} style={s.txn}>
          <View style={{ flex: 1 }}><Text style={s.txnT}>Car Racing · Lane {t.pick + 1}</Text><Text style={s.muted}>Winner Lane {t.winner + 1} · {new Date(t.created_at).toLocaleString()}</Text></View>
          <Text style={{ color: t.payout > 0 ? '#22C55E' : '#fff', fontWeight: '800' }}>{t.payout > 0 ? `+${formatCoins(t.payout - t.stake)}` : `-${formatCoins(t.stake)}`}</Text>
        </View>
      ))}
      {txns?.length === 0 && <Text style={[s.muted, { textAlign: 'center' }]}>No transactions yet</Text>}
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
  txn: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  txnT: { color: '#fff', fontWeight: '700' },
});
