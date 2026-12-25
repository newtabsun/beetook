// Admin → Desu AI: switch, limits, use and cost, questions he could not answer, and what the team teaches him.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { uploadMedia } from '../../lib/api';
import { Btn, Chip, Field, O, reportFail, Row, u } from '../profile/menuUi';
import * as A from '../../lib/admin';
import { notify } from '../../lib/notify';
import { showConfirm } from '../../components/DialogHost';

const bad = (e: unknown) => { reportFail(); notify(e instanceof Error ? e.message : String(e)); };
const sec = (ms: number) => (ms ? `${(ms / 1000).toFixed(1)} s` : '–');
const NO_PACK = { n: '', coins: '' };
const EMPTY = { id: null as number | null, title: '', body: '', enabled: true, gap: null as string | null };

export function DesuAdmin() {
  const [d, setD] = useState<A.DesuAdminData | null>(null);
  const [span, setSpan] = useState<'today' | 'week' | 'month'>('today');
  const [lim, setLim] = useState({ daily_free: '', daily_vip: '', daily_guest: '', daily_total: '' });
  const [packs, setPacks] = useState([NO_PACK, NO_PACK, NO_PACK]);
  const [note, setNote] = useState(EMPTY);
  const [failed, setFailed] = useState(false);
  const [health, setHealth] = useState<A.DesuHealth[]>([]);
  const [bg, setBg] = useState<string | null>(null); // chosen, not saved yet
  const load = useCallback(async () => {
    try {
      const x = await A.desuAdmin(); setD(x); void A.desuHealth().then(setHealth).catch(() => undefined); setFailed(false);
      setPacks([0, 1, 2].map((i) => { const p = x.settings.packs?.[i]; return p ? { n: String(p.n), coins: String(p.coins) } : NO_PACK; }));
      setLim({ daily_free: String(x.settings.daily_free), daily_vip: String(x.settings.daily_vip), daily_guest: String(x.settings.daily_guest), daily_total: String(x.settings.daily_total) });
    } catch (e) { setFailed(true); bad(e); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!d) return failed ? <Btn label="Try again" onPress={load} /> : <Text style={[u.hint, { marginTop: 12 }]}>Loading…</Text>;

  const set = async (p: Partial<A.DesuSettings>) => { setD({ ...d, settings: { ...d.settings, ...p } }); try { await A.desuSet(p); } catch (e) { bad(e); await load(); } };
  const saveLimits = async () => {
    const n = (v: string, max: number) => { const k = Number(v); if (!Number.isInteger(k) || k < 0 || k > max) throw new Error(`Enter a whole number from 0 to ${max.toLocaleString()}`); return k; };
    await A.desuSet({ daily_free: n(lim.daily_free, 500), daily_vip: n(lim.daily_vip, 500), daily_guest: n(lim.daily_guest, 100), daily_total: n(lim.daily_total, 1_000_000) }); notify('Saved'); await load();
  };
  const savePacks = async () => {
    const list = packs.filter((p) => p.n.trim() || p.coins.trim()).map((p) => ({ n: Number(p.n), coins: Number(p.coins) }));
    if (!list.length || list.some((p) => !Number.isInteger(p.n) || !Number.isInteger(p.coins) || p.n < 1 || p.coins < 1)) throw new Error('Every pack needs answers and a price in coins');
    const cheap = perCoin ? list.find((p) => p.coins / p.n < perCoin * 1.2) : undefined;
    if (cheap && !await showConfirm({ title: 'You may lose money', message: `${cheap.n} answers for ${cheap.coins} coins is close to or below your cost (about ${Math.ceil(perCoin * cheap.n)} coins).`, ok: 'Save anyway', cancel: 'Cancel' })) return;
    await A.desuSet({ packs: list }); notify('Saved'); await load();
  };
  // Average cost of one answer in coins (1,600 coins = 1 USD, 15 % store fee), from the last 30 days.
  const paidFor = d.month.answers - d.month.cached;
  const perCoin = paidFor >= 5 ? Number(d.month.usd) / paidFor * 1600 / 0.85 : 0;
  const pickBackground = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    if (a.width && a.height && a.height < a.width * 1.2) notify('A tall picture fits best (9:16)');
    setBg(a.uri);
  };
  const saveBackground = async (uri: string | null) => {
    const url = uri ? await uploadMedia(uri, 'photo', 1920) : null;
    await A.desuBackground(url); setBg(null); notify(url ? 'New background is live' : 'First background is back'); await load();
  };
  const shown = bg ?? d.settings.background ?? null;
  const tired = health.filter((h) => h.now);
  const s = d[span];
  const cells: [string, string][] = [
    ['People', String(s.people)], ['Answers', String(s.answers)], ['From store (free)', String(s.cached)], ['Failed', String(s.failed)],
    ['First words', sec(s.first_ms)], ['Whole answer', sec(s.total_ms)], ['Voice', `${Math.round(s.voice_sec / 60)} min`], ['Coins earned', (s.coins ?? 0).toLocaleString()], ['Cost (estimate)', `$${Number(s.usd).toFixed(Number(s.usd) < 1 ? 3 : 2)}`],
  ];
  return (
    <View>
      <View style={[u.gbox, { marginTop: 8 }]}>
        <Row icon="comment" label="Desu is on" toggle={d.settings.enabled} onPress={() => void set({ enabled: !d.settings.enabled })} />
        <Row icon="mic" label="Voice answers" hint="Voice is most of the cost" toggle={d.settings.voice} onPress={() => void set({ voice: !d.settings.voice })} />
        <Row icon="coin" label="Free mode" hint="No coins taken, bought answers stay" toggle={d.settings.free_mode} last onPress={() => void set({ free_mode: !d.settings.free_mode })} />
      </View>

      {!!tired.length && (
        <View style={[u.card, { marginTop: 10, borderColor: '#f59e0b' }]} testID="desu-health">
          <Text style={u.rowT}>AI service limit reached</Text>
          <Text style={u.hint}>Desu uses a backup now. Turn on billing in Google AI Studio for full speed and voice.</Text>
          {tired.map((h) => <Text key={h.model} style={u.hint}>{h.model}: {h.why} · until {new Date(h.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>)}
        </View>
      )}

      <Text style={[u.h3, { marginTop: 18 }]}>Background of Desu's page</Text>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <Image source={shown ? { uri: shown } : require('../aiHost/assets/desu-bg.jpg')} contentFit="cover" style={{ width: 108, height: 192, borderRadius: 12, backgroundColor: '#111' }} testID="desu-bg-preview" />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={u.hint}>{bg ? 'Not saved yet' : 'Best size 1080 × 1920'}</Text>
          <Btn label="Choose picture" onPress={() => pickBackground().catch(bad)} />
          {bg ? <Btn label="Save background" onPress={() => saveBackground(bg).catch(bad)} /> : null}
          {bg ? <Btn label="Cancel" onPress={() => setBg(null)} /> : d.settings.background ? <Btn label="Use first picture" onPress={() => saveBackground(null).catch(bad)} /> : null}
        </View>
      </View>

      <Text style={[u.h3, { marginTop: 18 }]}>Use and cost</Text>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>{([['today', 'Today'], ['week', '7 days'], ['month', '30 days']] as const).map(([k, l]) => <Chip key={k} label={l} on={span === k} onPress={() => setSpan(k)} />)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {cells.map(([l, v]) => <View key={l} style={[u.card, { width: '48%', flexGrow: 1 }]}><Text style={u.hint}>{l}</Text><Text style={[u.h3, { fontSize: 18 }]}>{v}</Text></View>)}
      </View>

      <Text style={[u.h3, { marginTop: 18 }]}>Answers per day</Text>
      <Field label="Signed-in user" keyboardType="number-pad" value={lim.daily_free} onChangeText={(v) => setLim({ ...lim, daily_free: v })} />
      <Field label="VIP member" keyboardType="number-pad" value={lim.daily_vip} onChangeText={(v) => setLim({ ...lim, daily_vip: v })} />
      <Field label="Guest" keyboardType="number-pad" value={lim.daily_guest} onChangeText={(v) => setLim({ ...lim, daily_guest: v })} />
      <Field label="All free answers together (cost ceiling)" keyboardType="number-pad" value={lim.daily_total} onChangeText={(v) => setLim({ ...lim, daily_total: v })} />
      <Btn label="Save limits" onPress={() => saveLimits().catch(bad)} />

      <Text style={[u.h3, { marginTop: 18 }]}>Answer packs</Text>
      <Text style={u.hint}>{perCoin ? `One answer costs you about ${perCoin.toFixed(1)} coins.` : 'Your real cost shows after 5 answers.'}</Text>
      {packs.map((p, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Field label="Answers" keyboardType="number-pad" value={p.n} onChangeText={(v) => setPacks(packs.map((x, k) => (k === i ? { ...x, n: v } : x)))} /></View>
          <View style={{ flex: 1 }}><Field label="Price in coins" keyboardType="number-pad" value={p.coins} onChangeText={(v) => setPacks(packs.map((x, k) => (k === i ? { ...x, coins: v } : x)))} /></View>
        </View>))}
      <Btn label="Save packs" onPress={() => savePacks().catch(bad)} />

      <Text style={[u.h3, { marginTop: 18 }]}>Could not answer ({d.gaps.length})</Text>
      {d.gaps.map((g) => (
        <View key={g.key} style={[u.card, { marginTop: 8 }]}>
          <Text style={u.rowT}>{g.question}</Text>
          <Text style={u.hint}>Asked {g.asks}× · {new Date(g.last_at).toLocaleString()}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Btn label="Teach Desu" onPress={() => { setNote({ ...EMPTY, title: g.question.slice(0, 80), gap: g.key }); notify('Write the answer below'); }} /></View>
            <View style={{ flex: 1 }}><Btn label="Ignore" onPress={() => A.desuDrop(null, g.key).then(load).catch(bad)} /></View>
          </View>
        </View>))}
      {!d.gaps.length && <Text style={u.hint}>Nothing open.</Text>}

      <Text style={[u.h3, { marginTop: 18 }]}>{note.id ? 'Edit note' : 'Teach Desu'}</Text>
      <Text style={u.hint}>Users can hear this. Never write secrets here.</Text>
      <Field label="Topic or question" value={note.title} maxLength={80} onChangeText={(v) => setNote({ ...note, title: v })} />
      <Field label="Correct answer" value={note.body} maxLength={1200} multiline style={{ height: 100 }} onChangeText={(v) => setNote({ ...note, body: v })} />
      <Btn label={note.id ? 'Save changes' : 'Add to knowledge'} onPress={() => A.desuNote(note).then(() => { setNote(EMPTY); notify('Desu knows it now'); return load(); }).catch(bad)} />
      {(!!note.id || !!note.gap) && <Btn label="Cancel" onPress={() => setNote(EMPTY)} />}
      {d.notes.map((n) => (
        <View key={n.id} style={[u.card, { marginTop: 8, opacity: n.enabled ? 1 : 0.6 }]}>
          <Text style={u.rowT}>{n.title}</Text><Text style={u.hint}>{n.body}</Text>
          <View style={{ flexDirection: 'row', gap: 18, marginTop: 10 }}>
            <Act label="Edit" onPress={() => setNote({ ...EMPTY, id: n.id, title: n.title, body: n.body, enabled: n.enabled })} />
            <Act label={n.enabled ? 'Turn off' : 'Turn on'} onPress={() => void A.desuNote({ ...n, enabled: !n.enabled }).then(load).catch(bad)} />
            <Act label="Delete" red onPress={() => void showConfirm({ title: 'Delete this note?', message: n.title, ok: 'Delete', cancel: 'Cancel' }).then((y) => (y ? A.desuDrop(n.id, null).then(load) : undefined)).catch(bad)} />
          </View>
        </View>))}

      {!!d.top.length && <Text style={[u.h3, { marginTop: 18 }]}>Most asked (answered free)</Text>}
      {d.top.map((t) => <Text key={t.question} style={u.hint}>{t.hits}× {t.question}</Text>)}
    </View>
  );
}
const Act = ({ label, onPress, red }: { label: string; onPress: () => void; red?: boolean }) => <Pressable onPress={onPress} hitSlop={8}><Text style={{ color: red ? '#f87171' : O, fontWeight: '800' }}>{label}</Text></Pressable>;
