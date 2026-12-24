// "Upload Schedule": broadcast a video file as a live, now or at a chosen time. Opened from the Go Live screen by users with access.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Icon } from '../../components/Icons';
import { useActiveInterval } from '../../lib/appActive';
import { PHOTO_MAX, uploadMedia } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { notify } from '../../lib/notify';
import { CLOSED, cancelUpload, limitText, retryUpload, schedBuy, schedDeleteVideo, schedMy, schedSave, schedStop, startUpload, timeText, useUpload, type SchedAccess, type SchedStream, type SchedVideo } from '../../lib/scheduledLive';
import { formatCoins, useWallet } from '../../lib/wallet';
import { Btn, Chip, Field, O, Page, reportFail, u } from '../profile/menuUi';

const CATS = ['Music', 'Food', 'Dance', 'Fashion', 'Talk', 'Gaming'];
const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hourOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const bad = (t: string, e: unknown) => { reportFail(); notify(t, friendlyError(e)); };

function Bar({ v }: { v: number }) {
  return <View style={s.bar}><View style={[s.fill, { width: `${Math.max(2, Math.min(100, v))}%` }]} /></View>;
}

function Buy({ a, onDone }: { a: SchedAccess; onDone: (x: SchedAccess) => void }) {
  const { coins, refresh } = useWallet();
  const [sure, setSure] = useState(false);
  const o = a.offer!;
  const poor = coins !== null && coins < o.price;
  const buy = async () => {
    try { const r = await schedBuy(o); void refresh(); notify('Access is open', `Until ${new Date(r.expires_at ?? '').toLocaleDateString()}`); onDone(r); } catch (e) { setSure(false); bad('Not bought', e); }
  };
  return (
    <View style={u.card} testID="sched-offer">
      <Text style={u.h3}>Broadcast your videos as a live</Text>
      <View style={s.line}><Text style={u.hint}>Price</Text><Text style={u.rowT}>🪙 {formatCoins(o.price)}</Text></View>
      <View style={s.line}><Text style={u.hint}>Valid for</Text><Text style={u.rowT}>{o.days} day{o.days === 1 ? '' : 's'}</Text></View>
      <View style={s.line}><Text style={u.hint}>Live time</Text><Text style={u.rowT}>{limitText(o.daily_minutes)}</Text></View>
      <View style={s.line}><Text style={u.hint}>Your coins</Text><Text style={u.rowT}>🪙 {coins === null ? '…' : formatCoins(coins)}</Text></View>
      {poor ? <Text style={s.err}>Not enough coins</Text>
        : sure ? <><Btn label={`Yes, pay 🪙 ${formatCoins(o.price)}`} onPress={buy} /><Pressable onPress={() => setSure(false)} style={s.plain}><Text style={u.hint}>Cancel</Text></Pressable></>
          : <Btn label="Get access" onPress={() => setSure(true)} />}
    </View>
  );
}

function Editor({ a, video, edit, onClose, onSaved }: { a: SchedAccess; video: SchedVideo; edit?: SchedStream; onClose: () => void; onSaved: () => void }) {
  const first = edit ? new Date(edit.starts_at) : new Date(Date.now() + 3600_000);
  const [title, setTitle] = useState(edit?.title ?? video.name.replace(/\.[^.]+$/, '').slice(0, 120));
  const [cat, setCat] = useState(edit?.category ?? 'Music');
  const [cover, setCover] = useState<string | null>(edit?.cover_url ?? null);
  const [now, setNow] = useState(!edit);
  const [day, setDay] = useState(dayOf(first)); const [hour, setHour] = useState(hourOf(first));
  const pick = async () => { const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsEditing: true, aspect: [1, 1] }); if (!r.canceled) setCover(r.assets[0].uri); };
  const save = async () => {
    try {
      if (!cover) throw new Error('Add a cover photo');
      let starts: Date | null = null;
      if (!now) {
        const m = `${day} ${hour}`.match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2})$/);
        starts = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
        if (!starts || Number.isNaN(starts.getTime()) || starts.getMinutes() !== +m![5] || starts.getDate() !== +m![3]) throw new Error('Check the date and time');
        if (starts.getTime() < Date.now()) throw new Error('Choose a time in the future');
      }
      await schedSave({ id: edit?.id ?? null, video: video.id, title, category: cat, cover: await uploadMedia(cover, 'photo', PHOTO_MAX.cover), starts });
      notify(now ? 'Your live is starting' : 'Scheduled', now ? 'It appears in the Live list in a few seconds' : starts!.toLocaleString());
      onSaved();
    } catch (e) { bad(now ? 'Could not start' : 'Could not schedule', e); }
  };
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => new Date(Date.now() + n * 86400_000));
  return (
    <Page title={edit ? 'Edit scheduled live' : 'New live from video'} onBack={onClose}>
      <View style={[u.card, { flexDirection: 'row', gap: 12, alignItems: 'center' }]}>
        <Pressable accessibilityLabel="Pick cover photo" onPress={() => void pick()} style={s.cover}>{cover ? <Image source={{ uri: cover }} style={{ width: '100%', height: '100%' }} /> : <Icon name="image" size={22} color={O} />}</Pressable>
        <View style={{ flex: 1 }}><Text style={u.rowT} numberOfLines={1}>{video.name}</Text><Text style={u.hint}>{timeText(video.seconds ?? 0)} · repeats until you stop it</Text></View>
      </View>
      <Field label="Live title" value={title} onChangeText={setTitle} maxLength={120} />
      <Text style={[u.lbl, { marginTop: 14 }]}>Category</Text>
      <View style={s.chips}>{CATS.map((c) => <Chip key={c} label={c} on={cat === c} onPress={() => setCat(c)} />)}</View>
      <Text style={[u.lbl, { marginTop: 14 }]}>Start</Text>
      <View style={s.chips}><Chip label="Now" on={now} onPress={() => setNow(true)} /><Chip label="Date & time" on={!now} onPress={() => setNow(false)} /></View>
      {!now && <>
        <View style={[s.chips, { marginTop: 10 }]}>{days.map((d, i) => <Chip key={i} label={i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })} on={day === dayOf(d)} onPress={() => setDay(dayOf(d))} />)}</View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Field label="Date (YYYY-MM-DD)" value={day} onChangeText={setDay} maxLength={10} /></View>
          <View style={{ flex: 1 }}><Field label="Time (24 h)" value={hour} onChangeText={setHour} maxLength={5} /></View>
        </View>
        <Text style={[u.hint, { marginTop: 6 }]}>Your phone's time: {hourOf(new Date())}</Text>
      </>}
      <Text style={[u.hint, { marginTop: 14 }]}>Viewers see a “Pre-recorded” label</Text>
      <Btn label={now ? 'Go live now' : edit ? 'Save' : 'Schedule'} onPress={save} />
      {a.left_s != null && <Text style={[u.hint, { marginTop: 8, textAlign: 'center' }]}>{timeText(a.left_s)} of live time left today</Text>}
    </Page>
  );
}

export function UploadLive({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState<SchedAccess | null>(null);
  const [err, setErr] = useState('');
  const [rights, setRights] = useState(false);
  const [edit, setEdit] = useState<{ video: SchedVideo; stream?: SchedStream } | null>(null);
  const [ask, setAsk] = useState(''); // id whose stop / delete waits for a second tap
  const up = useUpload();
  const load = useCallback(() => { schedMy().then((r) => { setA(r); setErr(''); }).catch((e) => { setErr(friendlyError(e)); setA((o) => o ?? CLOSED); }); }, []);
  useEffect(() => { load(); }, [load, up?.id]);
  useActiveInterval(load, 5000);
  const videos = a?.videos ?? []; const streams = a?.streams ?? [];

  const pick = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: 'video/*', copyToCacheDirectory: true });
      if (r.canceled) return;
      const f = r.assets[0];
      if (!/\.(mp4|mov|m4v|mkv|webm)$/i.test(f.name)) throw new Error('Use an MP4, MOV, MKV or WebM video');
      const size = f.size ?? f.file?.size ?? 0;
      if (size > (a?.max_file_mb ?? 0) * 1048576) throw new Error(`The file is too large (max ${mb((a?.max_file_mb ?? 0) * 1048576)})`);
      await startUpload({ uri: f.uri, name: f.name, size, file: f.file }, a?.server_url ?? '', rights);
      load();
    } catch (e) { bad('Upload', e); }
  };
  const act = async (f: () => Promise<void>, ok: string) => { setAsk(''); try { await f(); notify(ok); } catch (e) { bad('Scheduled live', e); } load(); };

  if (edit && a) return <Editor a={a} video={edit.video} edit={edit.stream} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />;
  return (
    <Page title="Upload Schedule" onBack={onClose}>
      {!a ? <ActivityIndicator color={O} style={{ marginTop: 30 }} /> : !a.visible ? <Text style={u.hint}>{err || 'This is not open for your account'}</Text>
        : !a.allowed ? <Buy a={a} onDone={setA} /> : (<>
          <View style={u.card} testID="sched-limit">
            <View style={s.line}><Text style={u.hint}>Live time today</Text><Text style={u.rowT}>{a.left_s == null ? 'No limit' : `${timeText(a.left_s)} left`}</Text></View>
            {a.left_s != null && !!a.daily_minutes && <Bar v={(100 * (a.used_s ?? 0)) / (a.daily_minutes * 60)} />}
            {a.left_s != null && a.left_s <= 600 && <Text style={s.err}>{a.left_s > 0 ? 'Your live stops when the time is used up' : 'Daily limit reached · resets at midnight (EAT)'}</Text>}
            {!!a.expires_at && <Text style={[u.hint, { marginTop: 6 }]}>Access until {new Date(a.expires_at).toLocaleString()}</Text>}
          </View>

          {streams.filter((x) => x.status === 'live' || x.status === 'scheduled').map((x) => (
            <View key={x.id} style={[u.card, { marginTop: 10 }]} testID={`sched-${x.status}`}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                {!!x.cover_url && <Image source={{ uri: x.cover_url }} style={s.thumb} />}
                <View style={{ flex: 1 }}>
                  <Text style={u.rowT} numberOfLines={1}>{x.title}</Text>
                  <Text style={[u.hint, x.status === 'live' && { color: '#FF5A4F', fontWeight: '800' }]}>{x.status === 'live' ? `LIVE · ${timeText((Date.now() - Date.parse(x.started_at ?? '')) / 1000)}` : new Date(x.starts_at).toLocaleString()}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {x.status === 'scheduled' && <View style={{ flex: 1 }}><Btn label="Edit" onPress={() => { const v = videos.find((q) => q.id === x.video_id); if (v) setEdit({ video: v, stream: x }); }} /></View>}
                <View style={{ flex: 1 }}><Btn danger label={ask === x.id ? 'Tap again to confirm' : x.status === 'live' ? 'Stop live' : 'Cancel'} onPress={() => (ask === x.id ? act(() => schedStop(x.id), x.status === 'live' ? 'Stopping…' : 'Cancelled') : setAsk(x.id))} /></View>
              </View>
            </View>
          ))}

          <Text style={[u.h3, { marginTop: 22 }]}>Your videos</Text>
          {up && (
            <View style={[u.card, { marginTop: 10 }]} testID="sched-upload">
              <Text style={u.rowT} numberOfLines={1}>{up.name}</Text>
              <Text style={u.hint}>{mb(up.sent)} of {mb(up.size)} · {Math.floor((100 * up.sent) / Math.max(1, up.size))}%</Text>
              <Bar v={(100 * up.sent) / Math.max(1, up.size)} />
              {!!up.error && <Text style={s.err}>{up.error}</Text>}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {!up.running && <View style={{ flex: 1 }}><Btn label="Retry" onPress={retryUpload} /></View>}
                <View style={{ flex: 1 }}><Btn danger label="Cancel upload" onPress={async () => { await cancelUpload(); load(); }} /></View>
              </View>
            </View>
          )}
          {videos.filter((v) => v.id !== up?.id).map((v) => (
            <View key={v.id} style={[u.card, { marginTop: 10 }]}>
              <Text style={u.rowT} numberOfLines={1}>{v.name}</Text>
              <Text style={[u.hint, v.status === 'failed' && { color: '#FF6B5E' }]}>{v.status === 'ready' ? `Ready · ${timeText(v.seconds ?? 0)}` : v.status === 'processing' ? `Preparing · ${v.progress}%` : v.status === 'failed' ? v.error || 'Failed' : 'Upload interrupted. Delete it and upload again.'}</Text>
              {v.status === 'processing' && <Bar v={v.progress} />}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {v.status === 'ready' && <View style={{ flex: 1 }}><Btn label="Go live" onPress={() => setEdit({ video: v })} /></View>}
                <View style={{ flex: 1 }}><Btn danger label={ask === v.id ? 'Tap again to confirm' : 'Delete'} onPress={() => (ask === v.id ? act(() => schedDeleteVideo(v.id), 'Deleted') : setAsk(v.id))} /></View>
              </View>
            </View>
          ))}
          {!up && (<View style={[u.card, { marginTop: 10 }]}>
            <Pressable accessibilityRole="checkbox" accessibilityLabel="I may broadcast this video" accessibilityState={{ checked: rights }} onPress={() => setRights(!rights)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[s.box, rights && { backgroundColor: O }]}>{rights && <Icon name="check" size={13} color="#000" />}</View>
              <Text style={[u.rowT, { flex: 1 }]}>I own this video or may broadcast it</Text>
            </Pressable>
            <View style={!rights || !a.server_on ? { opacity: 0.45 } : null} pointerEvents={!rights || !a.server_on ? 'none' : 'auto'}><Btn label="Upload a video" onPress={pick} /></View>
            <Text style={[u.hint, { marginTop: 8 }]}>{a.server_on ? `MP4, MOV, MKV, WebM · max ${a.max_minutes} min · ${mb((a.max_file_mb ?? 0) * 1048576)}` : 'The broadcast server is offline right now'}</Text>
          </View>)}

          {streams.some((x) => x.status === 'ended' || x.status === 'cancelled') && <Text style={[u.h3, { marginTop: 22 }]}>History</Text>}
          {streams.filter((x) => x.status === 'ended' || x.status === 'cancelled').slice(0, 10).map((x) => (
            <View key={x.id} style={s.hist}><Text style={[u.rowT, { flex: 1 }]} numberOfLines={1}>{x.title}</Text><Text style={u.hint}>{x.end_reason}{x.started_at && x.ended_at ? ` · ${timeText((Date.parse(x.ended_at) - Date.parse(x.started_at)) / 1000)}` : ''}</Text></View>
          ))}
        </>)}
    </Page>
  );
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginTop: 8 },
  fill: { height: '100%', borderRadius: 3, backgroundColor: O },
  err: { color: '#FF6B5E', fontSize: 12, fontWeight: '700', marginTop: 8 },
  plain: { alignItems: 'center', paddingTop: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cover: { width: 72, height: 72, borderRadius: 12, borderWidth: 2, borderColor: O, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumb: { width: 44, height: 44, borderRadius: 8 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: O, alignItems: 'center', justifyContent: 'center' },
  hist: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
});
