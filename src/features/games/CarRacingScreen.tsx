// Native port of the Car Racing wager bridge: player wagers on lane 1, pot = wager × 2,
// debited before the race and credited back to the balance on finish (same rules as web).
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatCoins, useWallet } from '../../lib/wallet';
import { colors } from '../../theme';

const LANES = 4;
const CARS = ['🏎️', '🚗', '🚙', '🚕'];

export function CarRacingScreen({ onClose }: { onClose: () => void }) {
  const { coins, adjust } = useWallet();
  const [wager, setWager] = useState('100');
  const [pos, setPos] = useState<number[]>(Array(LANES).fill(0));
  const [racing, setRacing] = useState(false);
  const [winner, setWinner] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const pot = useRef(0);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!racing) return;
    const t = setInterval(() => {
      setPos((p) => {
        const next = p.map((x) => Math.min(100, x + Math.random() * 4));
        const w = next.findIndex((x) => x >= 100);
        if (w >= 0) {
          setRacing(false);
          setWinner(w);
          if (pot.current > 0) {
            adjust(pot.current);
            setNotice(`ሽልማት +${formatCoins(pot.current)} ወደ balance ተጨምሯል`);
            pot.current = 0;
          }
        }
        return next;
      });
    }, 60);
    return () => clearInterval(t);
  }, [racing, adjust]);

  const start = () => {
    const n = parseInt(wager, 10);
    const amt = isNaN(n) || n < 0 ? 0 : n;
    const needed = amt * 2;
    if (needed > coins) { setNotice('በቂ balance የለም ለዚህ ውርርድ'); return; }
    pot.current = needed;
    if (needed > 0) adjust(-needed);
    setWinner(null);
    setPos(Array(LANES).fill(0));
    setRacing(true);
  };

  return (
    <View style={s.root}>
      <View style={s.head}>
        <Text style={s.title}>🏎️ Car Racing · LIVE</Text>
        <Text style={s.coins}>🪙 {formatCoins(coins)}</Text>
        <Pressable onPress={onClose} hitSlop={10}><Text style={s.x}>✕</Text></Pressable>
      </View>
      {!!notice && <Text style={s.notice}>{notice}</Text>}
      <View style={s.track}>
        {pos.map((p, i) => (
          <View key={i} style={s.lane}>
            <Text style={s.laneN}>{i + 1}</Text>
            <View style={s.road}><Text style={[s.car, { left: `${p * 0.88}%` }]}>{CARS[i]}</Text><View style={s.finish} /></View>
          </View>
        ))}
      </View>
      {winner !== null && <Text style={s.win}>🏁 Lane {winner + 1} አሸነፈ!</Text>}
      <View style={s.panel}>
        <Text style={s.label}>Wager (Lane 1) — pot = ×2</Text>
        <TextInput value={wager} onChangeText={setWager} keyboardType="number-pad" style={s.input} editable={!racing} />
        <Pressable disabled={racing} onPress={start} style={[s.btn, racing && { opacity: 0.4 }]}>
          <Text style={s.btnT}>{racing ? 'Racing…' : 'Start race'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14 },
  title: { color: '#fff', fontWeight: '800' },
  coins: { color: colors.primary, fontWeight: '800', backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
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
