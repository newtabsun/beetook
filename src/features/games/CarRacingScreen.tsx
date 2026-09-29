// Car Racing: the winner and payout are decided by the server (place_race_wager RPC).
// The client only animates the race toward the server-chosen winner.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { placeRaceWager } from '../../lib/api';
import { formatCoins, useWallet } from '../../lib/wallet';
import { colors } from '../../theme';
import { Icon } from '../../components/Icons';

const LANES = 4;
const CARS = ['#FFA500', '#FF3B30', '#22C55E', '#3B82F6'];

export function CarRacingScreen({ onClose }: { onClose: () => void }) {
  const { coins, setCoins, error } = useWallet();
  const [wager, setWager] = useState('100');
  const [pick, setPick] = useState(0);
  const [pos, setPos] = useState<number[]>(Array(LANES).fill(0));
  const [result, setResult] = useState<{ winner: number; payout: number; coins: number } | null>(null);
  const [racing, setRacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!racing || !result) return;
    const t = setInterval(() => {
      setPos((p) => {
        const next = p.map((x, i) => Math.min(i === result.winner ? 100 : 97, x + Math.random() * 4 + (i === result.winner ? 0.6 : 0)));
        if (next[result.winner] >= 100) {
          setRacing(false);
          setCoins(result.coins);
          setNotice(result.payout > 0 ? `You won! +${formatCoins(result.payout)}` : 'No luck this round');
        }
        return next;
      });
    }, 60);
    return () => clearInterval(t);
  }, [racing, result, setCoins]);

  const start = async () => {
    const amt = parseInt(wager, 10);
    if (isNaN(amt) || amt < 10) return setNotice('Minimum wager is 10');
    if (coins !== null && amt > coins) return setNotice('Insufficient balance');
    setBusy(true); setNotice('');
    try {
      const r = await placeRaceWager(pick, amt);
      setCoins((c) => (c === null ? c : c - amt));
      setResult(r); setPos(Array(LANES).fill(0)); setRacing(true);
    } catch (e) { setNotice((e as Error).message); }
    setBusy(false);
  };

  return (
    <View style={s.root}>
      <View style={s.head}>
        <View style={s.irow}><Icon name="car" size={20} color={colors.primary} /><Text style={s.title}>Car Racing</Text></View>
        <View style={[s.irow, s.coins]}><Icon name="coin" size={14} color={colors.primary} /><Text style={s.coinsT}>{coins === null ? '…' : formatCoins(coins)}</Text></View>
        <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={10} disabled={racing}><Icon name="x" size={22} /></Pressable>
      </View>
      {!!(notice || error) && <Text style={s.notice}>{notice || error}</Text>}
      <View style={s.track}>
        {pos.map((p, i) => (
          <Pressable key={i} style={s.lane} disabled={racing} onPress={() => setPick(i)}>
            <Text style={[s.laneN, pick === i && { color: colors.primary }]}>{i + 1}</Text>
            <View style={[s.road, pick === i && { borderWidth: 2, borderColor: colors.primary }]}><View style={[s.car, { left: `${p * 0.88}%` }]}><Icon name="car" size={28} color={CARS[i]} /></View><View style={s.finish} /></View>
          </Pressable>
        ))}
      </View>
      {!racing && result && <Text style={s.win}>Lane {result.winner + 1} wins!</Text>}
      <View style={s.panel}>
        <Text style={s.label}>Lane {pick + 1} wager — pays ×3</Text>
        <TextInput value={wager} onChangeText={setWager} keyboardType="number-pad" style={s.input} editable={!racing && !busy} />
        <Pressable disabled={racing || busy} onPress={() => void start()} style={[s.btn, (racing || busy) && { opacity: 0.4 }]}>
          {busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>{racing ? 'Racing…' : 'Start race'}</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14 },
  title: { color: '#fff', fontWeight: '800' },
  irow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coinsT: { color: colors.primary, fontWeight: '800' },
  coins: { backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  x: { color: '#fff', fontSize: 20 },
  notice: { marginHorizontal: 14, backgroundColor: colors.primary, color: '#000', fontWeight: '800', textAlign: 'center', padding: 6, borderRadius: 8 },
  track: { padding: 14, gap: 10 },
  lane: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  laneN: { color: '#fff', width: 16, fontWeight: '800' },
  road: { flex: 1, height: 44, backgroundColor: '#333', borderRadius: 6, justifyContent: 'center' },
  car: { position: 'absolute', fontSize: 28 },
  finish: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 6, backgroundColor: '#fff' },
  win: { color: colors.primary, textAlign: 'center', fontWeight: '900', fontSize: 18 },
  panel: { padding: 16, gap: 10, marginTop: 'auto' },
  label: { color: 'rgba(255,255,255,0.7)' },
  input: { backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 12, padding: 12, fontSize: 16 },
  btn: { backgroundColor: colors.primary, borderRadius: 99, padding: 14, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
});
