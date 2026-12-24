// Admin panel → Scheduled live: service switch, who may use it (free, paid, blocked), what is on air, purchases and daily use.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { notify } from '../../lib/notify';
import { admSched, admSchedConfig, admSchedGrant, admSchedRevoke, admSchedStop, limitText, timeText, type AdmSched } from '../../lib/scheduledLive';
import { Btn, Chip, Field, Row, reportFail, u } from '../profile/menuUi';

type Pick = { id: string; username: string } | null;
const when = (d?: string | null) => (d ? new Date(d).toLocaleString() : '');
const HOURS: [string, number | null][] = [['1 h', 60], ['2 h', 120], ['3 h', 180], ['6 h', 360], ['12 h', 720], ['Unlimited', null]];

export function ScheduledLiveAdmin({ picker }: { picker: (sel: Pick, on: (x: Pick) => void) => ReactNode }) {
  const [d, setD] = useState<AdmSched | null>(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);
  const [user, setUser] = useState<Pick>(null);
  const [kind, setKind] = useState<'free' | 'paid' | 'block'>('free');
  const [price, setPrice] = useState(''); const [days, setDays] = useState('7');
  const [lim, setLim] = useState<number | null>(60); const [note, setNote] = useState('');
  const [sure, setSure] = useState('');
  const load = useCallback(async () => { try { setD(await admSched()); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (f: () => Promise<unknown>, ok: string) => { setSure(''); try { await f(); notify(ok); await load(); } catch (e) { reportFail(); notify('Admin', e instanceof Error ? e.message : String(e)); } };
  const twice = (k: string, f: () => Promise<unknown>, ok: string) => (sure === k ? run(f, ok) : setSure(k));
  if (!d) return <Text style={u.hint}>{err || 'Loading…'}</Text>;
  const save = () => {
    const p = Math.floor(Number(price)); const n = Math.floor(Number(days));
    if (!all && !user) { reportFail(); return notify('Admin', 'Choose a user, or “Everybody”'); }
    if (kind === 'paid' && !(p > 0 && n > 0)) { reportFail(); return notify('Admin', 'Enter the price and the days'); }
    return run(() => admSchedGrant(all ? null : user!.id, kind, kind === 'paid' ? p : null, kind === 'paid' ? n : null, lim, note), 'Saved');
  };
  const grant = (g: AdmSched['grants'][number]) => `${g.kind === 'paid' ? `Paid · 🪙 ${g.price} · ${g.days} days · ` : g.kind === 'free' ? 'Free · ' : 'Blocked'}${g.kind === 'block' ? '' : limitText(g.daily_minutes)}`;
  const active = d.grants.filter((g) => g.active); const old = d.grants.filter((g) => !g.active);
  return (<View>
    <View style={u.gbox}>
      <Row icon="radio" label="Service open" hint={d.config.enabled ? 'Users with access can see it' : 'Closed for everybody'} toggle={d.config.enabled} onPress={() => void run(() => admSchedConfig(!d.config.enabled, null, null), d.config.enabled ? 'Closed for everybody' : 'Open')} />
      <Row last icon="globe" label={d.config.server_on ? 'Server online' : 'Server offline'} hint={d.config.server_on ? d.config.server_url ?? '' : 'Nothing can be uploaded or broadcast'} onPress={() => void load()} value="Refresh" />
    </View>

    <Text style={[u.h3, { marginTop: 20 }]}>Give access</Text>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Chip label="One user" on={!all} onPress={() => setAll(false)} /><Chip label="Everybody" on={all} onPress={() => { setAll(true); if (kind === 'block') setKind('free'); }} /></View>
    {!all && picker(user, setUser)}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}><Chip label="Free" on={kind === 'free'} onPress={() => setKind('free')} /><Chip label="Paid" on={kind === 'paid'} onPress={() => setKind('paid')} />{!all && <Chip label="Block" on={kind === 'block'} onPress={() => setKind('block')} />}</View>
    {kind === 'paid' && <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="Price (coins)" value={price} onChangeText={(t) => setPrice(t.replace(/\D/g, ''))} keyboardType="number-pad" /></View>
      <View style={{ flex: 1 }}><Field label="Valid (days)" value={days} onChangeText={(t) => setDays(t.replace(/\D/g, ''))} keyboardType="number-pad" /></View>
    </View>}
    {kind === 'paid' && <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>{['1', '7', '30'].map((x) => <Chip key={x} label={`${x} day${x === '1' ? '' : 's'}`} on={days === x} onPress={() => setDays(x)} />)}</View>}
    {kind !== 'block' && <><Text style={[u.lbl, { marginTop: 14 }]}>Live time per day</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{HOURS.map(([l, m]) => <Chip key={l} label={l} on={lim === m} onPress={() => setLim(m)} />)}</View></>}
    <Field label="Note (only for administrators)" value={note} onChangeText={setNote} />
    <Btn label="Save" onPress={save} />

    <Text style={[u.h3, { marginTop: 22 }]}>Who has access</Text>
    {active.map((g) => (<View key={g.id} style={[u.card, { marginTop: 8 }]}>
      <Text style={u.rowT}>{g.user_id ? `@${g.username ?? g.user_id}` : 'Everybody'}</Text><Text style={u.hint}>{grant(g)}{g.note ? ` · ${g.note}` : ''}</Text>
      <Btn danger label={sure === g.id ? 'Tap again to confirm' : g.kind === 'block' ? 'Unblock' : 'Take away'} onPress={() => twice(g.id, () => admSchedGrant(g.user_id, null, null, null, null, ''), 'Done')} /></View>))}
    {!active.length && <Text style={u.hint}>Nobody.</Text>}

    <Text style={[u.h3, { marginTop: 22 }]}>On air and planned</Text>
    {d.streams.map((x) => (<View key={x.id} style={[u.card, { marginTop: 8 }]}>
      <Text style={u.rowT}>{x.title} · @{x.username}</Text><Text style={u.hint}>{x.status === 'live' ? `LIVE since ${when(x.started_at)}` : when(x.starts_at)} · {x.video}</Text>
      <Btn danger label={sure === x.id ? 'Tap again to confirm' : 'Stop'} onPress={() => twice(x.id, () => admSchedStop(x.id), 'Stopping…')} /></View>))}
    {!d.streams.length && <Text style={u.hint}>Nothing.</Text>}

    <Text style={[u.h3, { marginTop: 22 }]}>Purchases</Text>
    {d.purchases.map((p) => { const on = !p.revoked_at && Date.parse(p.expires_at) > Date.now(); return (<View key={p.id} style={[u.card, { marginTop: 8 }]}>
      <Text style={u.rowT}>@{p.username} · 🪙 {p.coins}</Text><Text style={u.hint}>{when(p.created_at)} · {p.days} days · {limitText(p.daily_minutes)} · {p.revoked_at ? `ended, 🪙 ${p.refunded} returned` : on ? `until ${when(p.expires_at)}` : 'finished'}</Text>
      {on && <Btn danger label={sure === p.id ? 'Tap again to confirm' : 'End and refund unused days'} onPress={() => twice(p.id, () => admSchedRevoke(p.id, true), 'Ended')} />}</View>); })}
    {!d.purchases.length && <Text style={u.hint}>None.</Text>}

    <Text style={[u.h3, { marginTop: 22 }]}>Daily use</Text>
    {d.usage.map((x) => <Text key={x.day + x.user_id} style={[u.hint, { marginTop: 6 }]}>{x.day} · @{x.username} · {timeText(Number(x.seconds))}</Text>)}
    {!d.usage.length && <Text style={u.hint}>None.</Text>}

    {!!old.length && <Text style={[u.h3, { marginTop: 22 }]}>Access history</Text>}
    {old.slice(0, 30).map((g) => <Text key={g.id} style={[u.hint, { marginTop: 6 }]}>{g.user_id ? `@${g.username}` : 'Everybody'} · {grant(g)} · {when(g.created_at)} – {when(g.closed_at)}</Text>)}
  </View>);
}
