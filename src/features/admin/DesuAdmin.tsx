// Admin → Desu AI: switch, limits, use and cost, questions he could not answer, and what the team teaches him.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Btn, Chip, Field, O, reportFail, Row, u } from '../profile/menuUi';
import * as A from '../../lib/admin';
import { notify } from '../../lib/notify';
import { showConfirm } from '../../components/DialogHost';

const bad = (e: unknown) => { reportFail(); notify(e instanceof Error ? e.message : String(e)); };
const sec = (ms: number) => (ms ? `${(ms / 1000).toFixed(1)} s` : '–');
const EMPTY = { id: null as number | null, title: '', body: '', enabled: true, gap: null as string | null };

export function DesuAdmin() {
  const [d, setD] = useState<A.DesuAdminData | null>(null);
  const [span, setSpan] = useState<'today' | 'week' | 'month'>('today');
  const [lim, setLim] = useState({ daily_free: '', daily_guest: '', daily_total: '' });
  const [note, setNote] = useState(EMPTY);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const x = await A.desuAdmin(); setD(x); setFailed(false);
      setLim({ daily_free: String(x.settings.daily_free), daily_guest: String(x.settings.daily_guest), daily_total: String(x.settings.daily_total) });
    } catch (e) { setFailed(true); bad(e); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!d) return failed ? <Btn label="Try again" onPress={load} /> : <Text style={[u.hint, { marginTop: 12 }]}>Loading…</Text>;

  const set = async (p: Partial<A.DesuSettings>) => { setD({ ...d, settings: { ...d.settings, ...p } }); try { await A.desuSet(p); } catch (e) { bad(e); await load(); } };
  const saveLimits = async () => {
    const n = (v: string, max: number) => { const k = Number(v); if (!Number.isInteger(k) || k < 0 || k > max) throw new Error(`Enter a whole number from 0 to ${max.toLocaleString()}`); return k; };
    await A.desuSet({ daily_free: n(lim.daily_free, 500), daily_guest: n(lim.daily_guest, 100), daily_total: n(lim.daily_total, 1_000_000) }); notify('Saved'); await load();
  };
  const s = d[span];
  const cells: [string, string][] = [
    ['People', String(s.people)], ['Answers', String(s.answers)], ['From store (free)', String(s.cached)], ['Failed', String(s.failed)],
    ['First words', sec(s.first_ms)], ['Whole answer', sec(s.total_ms)], ['Voice', `${Math.round(s.voice_sec / 60)} min`], ['Cost (estimate)', `$${Number(s.usd).toFixed(Number(s.usd) < 1 ? 3 : 2)}`],
  ];
  return (
    <View>
      <View style={[u.gbox, { marginTop: 8 }]}>
        <Row icon="comment" label="Desu is on" toggle={d.settings.enabled} onPress={() => void set({ enabled: !d.settings.enabled })} />
        <Row icon="mic" label="Voice answers" hint="Voice is most of the cost" toggle={d.settings.voice} last onPress={() => void set({ voice: !d.settings.voice })} />
      </View>

      <Text style={[u.h3, { marginTop: 18 }]}>Use and cost</Text>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>{([['today', 'Today'], ['week', '7 days'], ['month', '30 days']] as const).map(([k, l]) => <Chip key={k} label={l} on={span === k} onPress={() => setSpan(k)} />)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {cells.map(([l, v]) => <View key={l} style={[u.card, { width: '48%', flexGrow: 1 }]}><Text style={u.hint}>{l}</Text><Text style={[u.h3, { fontSize: 18 }]}>{v}</Text></View>)}
      </View>

      <Text style={[u.h3, { marginTop: 18 }]}>Answers per day</Text>
      <Field label="Signed-in user" keyboardType="number-pad" value={lim.daily_free} onChangeText={(v) => setLim({ ...lim, daily_free: v })} />
      <Field label="Guest" keyboardType="number-pad" value={lim.daily_guest} onChangeText={(v) => setLim({ ...lim, daily_guest: v })} />
      <Field label="All users together (cost ceiling)" keyboardType="number-pad" value={lim.daily_total} onChangeText={(v) => setLim({ ...lim, daily_total: v })} />
      <Btn label="Save limits" onPress={() => saveLimits().catch(bad)} />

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
