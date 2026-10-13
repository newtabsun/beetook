import { friendlyError } from '../../lib/errors';
// Wallet — mirrors web WalletView: balance, Recharge / Withdraw / Payment method, filtered transactions. Server-owned via RPC.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icons';
import { notify } from '../../lib/notify';
import { formatCoins, useWallet } from '../../lib/wallet';
import { loadSettings, recharge, saveSettings, walletHistory, withdraw, type Settings, type Txn } from '../../lib/menu';
import { BottomSheet, Btn, Chip, Field, O, Page, u } from '../profile/menuUi';

type Cur = 'ETB' | 'USD';
type Method = { id: string; label: string; detail: string; cur: Cur; icon: IconName };
export const METHODS: Method[] = [
  { id: 'telebirr', label: 'telebirr', detail: 'Mobile money', cur: 'ETB', icon: 'phone' },
  { id: 'cbe', label: 'CBE Birr', detail: 'Commercial Bank of Ethiopia', cur: 'ETB', icon: 'store' },
  { id: 'card', label: 'Visa / Mastercard', detail: 'Debit or credit card', cur: 'ETB', icon: 'wallet' },
  { id: 'paypal', label: 'PayPal', detail: 'Pay in USD', cur: 'USD', icon: 'globe' },
  { id: 'usdt', label: 'USDT', detail: 'TRC-20 wallet', cur: 'USD', icon: 'coin' },
];
const ETB_PACKS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
const USD_PACKS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 750, 1000];
const RATE: Record<Cur, number> = { ETB: 10, USD: 1600 };
const FILTERS = [['all', 'All'], ['recharge', 'Recharge'], ['withdraw', 'Withdraw'], ['boost', 'Boost video'], ['gift_sent', 'Send gift'], ['gift_received', 'Receive gift']] as const;
const money = (c: Cur, n: number) => (c === 'USD' ? `$${n.toLocaleString('en-US')}` : `${n.toLocaleString('en-US')} ETB`);

export function WalletScreen({ onBack }: { onBack: () => void }) {
  const { coins, refresh } = useWallet();
  const [txns, setTxns] = useState<Txn[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [mode, setMode] = useState<null | 'recharge' | 'withdraw' | 'methods'>(null);
  const [filter, setFilter] = useState<string>('all');
  const [cur, setCur] = useState<Cur>('ETB');
  const [pack, setPack] = useState(0);
  const [custom, setCustom] = useState('');
  const [wCoins, setWCoins] = useState('');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setTxns([...new Map((await walletHistory()).map((t) => [t.id, t])).values()]); } catch (e) { setTxns([]); notify('Could not load transactions', friendlyError(e)); }
  }, []);
  useEffect(() => { void load(); loadSettings().then(setSettings).catch(() => undefined); }, [load]);

  const earnings = useMemo(() => (txns ?? []).filter((t) => t.category === 'gift_received').reduce((n, t) => n + Number(t.amount), 0), [txns]);
  const visible = (txns ?? []).filter((t) => filter === 'all' || t.category === filter);
  const packs = cur === 'USD' ? USD_PACKS : ETB_PACKS;
  const amount = custom ? Number(custom) || 0 : packs[pack];
  const curMethods = METHODS.filter((m) => m.cur === (mode === 'recharge' ? cur : 'ETB'));
  const method = curMethods.find((m) => m.id === settings?.method) ?? curMethods[0];

  const close = () => { setMode(null); setCustom(''); setCur('ETB'); setPack(0); setWCoins(''); setAccount(''); };
  const setMethod = async (id: string, toast = true) => {
    if (!settings) return;
    const next = { ...settings, method: id };
    setSettings(next);
    try { await saveSettings(next); if (toast) notify(`${METHODS.find((m) => m.id === id)?.label} set as the default method`); } catch (e) { notify('Could not save', friendlyError(e)); }
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); await Promise.all([refresh(), load()]); close(); notify(ok); } catch (e) { notify('Error', friendlyError(e)); } finally { setBusy(false); }
  };
  const doRecharge = () => {
    if (amount < packs[0]) return notify(`Minimum recharge is ${money(cur, packs[0])}`);
    void run(() => recharge(cur, amount, method.label), `${formatCoins(amount * RATE[cur])} coins added`);
  };
  const doWithdraw = () => {
    const n = Number(wCoins) || 0;
    if (n < 1000) return notify('Minimum withdrawal is 1,000 coins (100 ETB)');
    if (coins !== null && n > coins) return notify('Not enough coins');
    if (account.trim().length < 4) return notify('Enter the account number');
    void run(() => withdraw(n, method.label, account.trim()), 'Withdrawal requested — arriving within 24h');
  };

  const MethodRow = ({ m, on, onPress }: { m: Method; on: boolean; onPress: () => void }) => (
    <Pressable accessibilityLabel={m.label} onPress={onPress} style={[s.method, on && { borderColor: 'rgba(255,165,0,0.6)', backgroundColor: 'rgba(255,165,0,0.08)' }]}>
      <View style={s.mIcon}><Icon name={m.icon} size={16} color={O} /></View>
      <View style={{ flex: 1 }}><Text style={u.rowT}>{m.label}</Text><Text style={u.hint}>{m.detail}</Text></View>
      <View style={[s.radio, on && { borderColor: O, backgroundColor: O }]} />
    </Pressable>
  );

  const sheet = mode && (
    <BottomSheet label={mode} onClose={close}>
      {mode === 'methods' ? (
        <>
          <Text style={u.h3}>Payment method</Text>
          <Text style={u.sub}>Choose the default account used for recharge and withdrawal.</Text>
          <View style={{ gap: 8, marginTop: 14 }}>{METHODS.map((m) => <MethodRow key={m.id} m={m} on={m.id === settings?.method} onPress={() => void setMethod(m.id)} />)}</View>
        </>
      ) : mode === 'withdraw' ? (
        <>
          <Text style={u.h3}>Withdraw</Text>
          <Text style={u.sub}>Available: {formatCoins(coins ?? 0)} coins · 10 coins = 1 ETB. Paid out in ETB within 24h.</Text>
          <Field label="Coins to withdraw" value={wCoins} keyboardType="numeric" placeholder="1000" onChangeText={(v) => setWCoins(v.replace(/\D/g, ''))} />
          <Text style={s.conv}>{formatCoins(Number(wCoins) || 0)} coins → {money('ETB', (Number(wCoins) || 0) / 10)}</Text>
          <Text style={[u.lbl, { marginTop: 12 }]}>Payout method</Text>
          <View style={{ gap: 8 }}>{curMethods.map((m) => <MethodRow key={m.id} m={m} on={m.id === method.id} onPress={() => void setMethod(m.id, false)} />)}</View>
          <Field label="Account / phone number" value={account} placeholder="0911223344" onChangeText={setAccount} />
          <Btn label={busy ? 'Processing…' : 'Request withdrawal'} busy={busy} onPress={doWithdraw} />
        </>
      ) : (
        <>
          <View style={s.tabs}>
            {(['ETB', 'USD'] as Cur[]).map((c) => (
              <Pressable key={c} accessibilityLabel={c} onPress={() => { setCur(c); setPack(0); setCustom(''); }} style={[s.tab, cur === c && { backgroundColor: O }]}>
                <Text style={[s.tabT, cur === c && { color: '#000' }]}>{c === 'ETB' ? '🇪🇹 ETB' : '💵 USDT'}</Text>
              </Pressable>
            ))}
          </View>
          <View style={s.packs}>
            {packs.map((p, i) => {
              const on = !custom && i === pack;
              return (
                <Pressable key={p} accessibilityLabel={`Pack ${p}`} onPress={() => { setPack(i); setCustom(''); }} style={[s.pack, on && { borderColor: O, backgroundColor: 'rgba(255,165,0,0.12)' }]}>
                  <Text style={s.packP}>{cur === 'USD' ? `$${p}` : p.toLocaleString('en-US')}</Text>
                  <Text style={s.packC}>{cur}</Text>
                  <Text style={s.packK}>🪙 {formatCoins(p * RATE[cur])}</Text>
                </Pressable>
              );
            })}
          </View>
          <Field label={`Or enter an amount (${cur})`} value={custom} keyboardType="numeric" placeholder="0" onChangeText={(v) => setCustom(v.replace(/\D/g, ''))} />
          <Text style={s.conv}>{money(cur, amount)} → {formatCoins(amount * RATE[cur])} coins</Text>
          <Text style={[u.lbl, { marginTop: 12 }]}>Payment method</Text>
          <View style={{ gap: 8 }}>{curMethods.map((m) => <MethodRow key={m.id} m={m} on={m.id === method.id} onPress={() => void setMethod(m.id, false)} />)}</View>
          <Btn label={busy ? 'Processing…' : `Recharge ${money(cur, amount)}`} busy={busy} onPress={doRecharge} />
        </>
      )}
    </BottomSheet>
  );

  return (
    <Page title="Wallet" onBack={onBack} overlay={sheet}>
      <View style={s.card}>
        <Text style={s.cap}>▣ AVAILABLE BALANCE</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <Icon name="coin" size={24} color={O} />
          <Text testID="wallet-balance" style={s.big}>{coins === null ? '…' : formatCoins(coins)}</Text>
          <Text style={s.unit}>coins</Text>
        </View>
        <View style={s.earn}>
          <Text style={u.hint}>↗ Total earnings</Text>
          <Text style={u.rowT}>{formatCoins(earnings)} coins</Text>
        </View>
      </View>
      <View style={s.quick}>
        {([['plus', 'Recharge', 'recharge'], ['arrow', 'Withdraw', 'withdraw'], ['wallet', 'Payment method', 'methods']] as const).map(([ic, l, m], i) => (
          <Pressable key={l} accessibilityLabel={l} onPress={() => setMode(m)} style={[s.qa, i === 0 && { backgroundColor: O, borderColor: O }]}>
            <Icon name={ic} size={20} color={i === 0 ? '#000' : O} />
            <Text style={[s.qaT, i === 0 && { color: '#000' }]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.sec}><Text style={u.ght}>Transaction</Text><View style={s.line} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
        {FILTERS.map(([id, l]) => <Chip key={id} label={l} on={filter === id} onPress={() => setFilter(id)} />)}
      </ScrollView>
      {txns === null ? <ActivityIndicator color={O} /> : visible.length === 0 ? (
        <Text style={[u.hint, { textAlign: 'center', paddingVertical: 40 }]}>No transactions in this filter yet.</Text>
      ) : visible.map((t) => (
        <View key={t.id} testID="wallet-txn" style={s.txn}>
          <View style={[s.tIcon, { backgroundColor: t.kind === 'in' ? 'rgba(34,197,94,0.15)' : 'rgba(255,59,48,0.15)' }]}>
            <Text style={{ color: t.kind === 'in' ? '#22C55E' : '#FF3B30', fontWeight: '900' }}>{t.kind === 'in' ? '↙' : '↗'}</Text>
          </View>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={u.rowT}>{t.title}</Text><Text numberOfLines={1} style={u.hint}>{t.sub}</Text></View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: t.kind === 'in' ? '#22C55E' : '#fff', fontWeight: '800' }}>{t.kind === 'in' ? '+' : '−'}{formatCoins(Number(t.amount))}</Text>
            <Text style={s.tTime}>{t.status === 'pending' ? 'Pending' : t.status === 'failed' ? 'Failed' : new Date(t.created_at).toLocaleString()}</Text>
          </View>
        </View>
      ))}
    </Page>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,165,0,0.25)', backgroundColor: '#140E06', padding: 20 },
  cap: { color: O, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  big: { color: '#fff', fontSize: 30, fontWeight: '800' },
  unit: { color: 'rgba(255,255,255,0.55)', fontWeight: '700' },
  earn: { marginTop: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', padding: 10, gap: 2 },
  quick: { flexDirection: 'row', gap: 8, marginTop: 16 },
  qa: { flex: 1, alignItems: 'center', gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F' },
  qaT: { color: '#fff', fontSize: 11, fontWeight: '800', textAlign: 'center' },
  sec: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, marginBottom: 8 },
  line: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.1)' },
  txn: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F', marginBottom: 8 },
  tIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tTime: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center' },
  tabT: { color: 'rgba(255,255,255,0.6)', fontWeight: '800' },
  packs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  pack: { width: '23%', padding: 8, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F', alignItems: 'center' },
  packP: { color: '#fff', fontSize: 12, fontWeight: '800' },
  packC: { color: 'rgba(255,255,255,0.45)', fontSize: 9, fontWeight: '700' },
  packK: { color: O, fontSize: 10, fontWeight: '800', marginTop: 4 },
  conv: { color: O, fontSize: 11, fontWeight: '700', marginTop: 6 },
  method: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F' },
  mIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)' },
});
