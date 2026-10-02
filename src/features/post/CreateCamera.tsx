// Full-screen camera-first create entry: tap = photo, hold = video, upload, Go Live, filters, theme slideshows.
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Icon, type IconName } from '../../components/Icons';
import { notify } from '../../lib/notify';
import { colors } from '../../theme';
import { FILTERS } from '../editor/EditTools';
import { DEFAULT_THEME_ID, type MediaEdit } from '../editor/edit';
import { THEMES_105 } from '../editor/themes105';
import type { PostDraft } from './usePosts';

export interface CapturedMedia { kind: PostDraft['kind']; sources: string[]; edit?: MediaEdit }

const MAX_THEME_PHOTOS = 15;
const MAX_VIDEO_SECONDS = 180;
const themeFor = (cats: string[]) => THEMES_105.find((t) => cats.includes(t.cat))?.id ?? DEFAULT_THEME_ID;
const THEMES = [
  { key: 'celebrate', name: 'Celebrate', cats: ['ethio_flag'], img: require('../../../assets/themes/theme-celebrate-1.jpg') },
  { key: 'travel', name: 'Travel', cats: ['exaggerated'], img: require('../../../assets/themes/theme-travel-1.jpg') },
  { key: 'neon', name: 'Neon Night', cats: ['nightclub', 'neon_curtain'], img: require('../../../assets/themes/theme-neon-1.jpg') },
  { key: 'soft', name: 'Soft Love', cats: ['heart_visualizer'], img: require('../../../assets/themes/theme-soft-2.jpg') },
];

type Panel = 'none' | 'filters' | 'themes';

export function CreateCamera({ onMedia, onLive, onClose }: {
  onMedia: (m: CapturedMedia) => void; onLive: () => void; onClose: () => void;
}) {
  const cam = useRef<CameraView>(null);
  const [perm, askPerm] = useCameraPermissions();
  const [mic, askMic] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState(false);
  const [timer, setTimer] = useState(0);
  const [count, setCount] = useState(0);
  const [filter, setFilter] = useState('none');
  const [panel, setPanel] = useState<Panel>('none');
  const [mode, setMode] = useState<'picture' | 'video'>('picture');
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  const edit = (): MediaEdit | undefined => (filter !== 'none' ? { filter } : undefined);
  const delay = async () => {
    for (let i = timer; i > 0; i--) { setCount(i); await new Promise((r) => setTimeout(r, 1000)); }
    setCount(0);
  };

  const takePhoto = async () => {
    if (!cam.current) return;
    await delay();
    try {
      const p = await cam.current.takePictureAsync({ quality: 0.85 });
      if (p?.uri) onMedia({ kind: 'photos', sources: [p.uri], edit: edit() });
    } catch (e) { notify('Could not take photo', (e as Error).message); }
  };

  const startRec = async () => {
    if (!cam.current || recording) return;
    if (!mic?.granted && !(await askMic()).granted) { notify('Microphone access is needed to record video'); return; }
    if (mode !== 'video') { setMode('video'); await new Promise((r) => setTimeout(r, 350)); }
    await delay();
    setRecording(true); setSecs(0);
    tick.current = setInterval(() => setSecs((s) => s + 1), 1000);
    try {
      const v = await cam.current.recordAsync({ maxDuration: MAX_VIDEO_SECONDS });
      if (v?.uri) onMedia({ kind: 'video', sources: [v.uri], edit: edit() });
    } catch (e) { notify('Could not record video', (e as Error).message); }
    if (tick.current) clearInterval(tick.current);
    setRecording(false);
  };
  const stopRec = () => { if (recording) cam.current?.stopRecording(); };

  const upload = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 35, quality: 0.8 });
    if (r.canceled || !r.assets.length) return;
    const vid = r.assets.find((a) => a.type === 'video');
    if (vid) onMedia({ kind: 'video', sources: [vid.uri], edit: edit() });
    else onMedia({ kind: 'photos', sources: r.assets.map((a) => a.uri), edit: edit() });
  };

  const useTheme = async (t: (typeof THEMES)[number]) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_THEME_PHOTOS, quality: 0.8 });
    if (r.canceled || !r.assets.length) return;
    if (r.assets.length > MAX_THEME_PHOTOS) notify(`Only the first ${MAX_THEME_PHOTOS} photos were used`);
    onMedia({ kind: 'photos', sources: r.assets.slice(0, MAX_THEME_PHOTOS).map((a) => a.uri), edit: { themeId: themeFor(t.cats), seconds: 2, ...edit() } });
  };

  const css = FILTERS.find((f) => f.id === filter)?.css;
  const Side = ({ icon, label, on, onPress }: { icon: IconName; label: string; on?: boolean; onPress: () => void }) => (
    <Pressable accessibilityLabel={label} onPress={onPress} style={s.side}>
      <View style={[s.sideIc, on && { backgroundColor: colors.primary }]}><Icon name={icon} size={20} color={on ? '#000' : '#fff'} /></View>
      <Text style={s.sideT}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={s.root}>
      {perm?.granted ? (
        <View style={[StyleSheet.absoluteFill, css ? ({ filter: css } as ViewStyle) : null]}>
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={facing} mode={mode} enableTorch={flash}
            flash={flash ? 'on' : 'off'} mirror={facing === 'front'} />
        </View>
      ) : (
        <View style={s.perm}>
          <Icon name="camera" size={40} />
          <Text style={s.permT}>Allow camera access to shoot photos and videos</Text>
          <Pressable style={s.permBtn} onPress={() => void askPerm()}><Text style={s.permBtnT}>Allow camera</Text></Pressable>
          <Text style={s.permS}>You can still Upload, Go Live or use a Theme below.</Text>
        </View>
      )}

      <View style={s.top}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={s.close}><Icon name="x" size={22} /></Pressable>
        {recording && <View style={s.rec}><View style={s.recDot} /><Text style={s.recT}>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</Text></View>}
      </View>

      <View style={s.rail}>
        <Side icon="rotateR" label="Flip" onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} />
        <Side icon="flame" label="Flash" on={flash} onPress={() => setFlash((v) => !v)} />
        <Side icon="clock" label={timer ? `${timer}s` : 'Timer'} on={!!timer} onPress={() => setTimer((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))} />
        <Side icon="sparkles" label="Filters" on={panel === 'filters'} onPress={() => setPanel((p) => (p === 'filters' ? 'none' : 'filters'))} />
        <Side icon="layers" label="Themes" on={panel === 'themes'} onPress={() => setPanel((p) => (p === 'themes' ? 'none' : 'themes'))} />
      </View>

      {count > 0 && <Text style={s.count}>{count}</Text>}

      <View style={s.bottom}>
        {panel === 'filters' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
            {FILTERS.map((f) => (
              <Pressable key={f.id} onPress={() => setFilter(f.id)} style={[s.chip, filter === f.id && s.chipOn]}>
                <Text style={[s.chipT, filter === f.id && { color: '#000' }]}>{f.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {panel === 'themes' && (
          <View>
            <Text style={s.themeH}>Pick a theme, then up to {MAX_THEME_PHOTOS} photos</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
              {THEMES.map((t) => (
                <Pressable key={t.key} onPress={() => void useTheme(t)} style={s.theme} accessibilityLabel={`Theme ${t.name}`}>
                  <Image source={t.img} style={s.themeImg} />
                  <Text style={s.themeT}>{t.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
        <View style={s.modes}>
          {(['picture', 'video'] as const).map((m) => (
            <Pressable key={m} disabled={recording} onPress={() => setMode(m)}><Text style={[s.mode, mode === m && s.modeOn]}>{m === 'picture' ? 'Photo' : 'Video'}</Text></Pressable>
          ))}
        </View>
        <View style={s.row}>
          <Pressable accessibilityLabel="Upload" onPress={() => void upload()} style={s.act}>
            <View style={s.actIc}><Icon name="image" size={22} /></View><Text style={s.actT}>Upload</Text>
          </Pressable>
          <Pressable accessibilityLabel={mode === 'video' ? 'Record video' : 'Take photo'} disabled={!perm?.granted}
            onPress={() => { if (recording) stopRec(); else if (mode === 'video') void startRec(); else void takePhoto(); }}
            onLongPress={() => void startRec()} onPressOut={() => { if (recording && mode === 'picture') stopRec(); }}
            style={[s.shutter, !perm?.granted && { opacity: 0.4 }]}>
            <View style={[s.shutterIn, (mode === 'video' || recording) && s.shutterRec, recording && s.shutterStop]} />
          </Pressable>
          <Pressable accessibilityLabel="Go Live" onPress={onLive} style={s.act}>
            <View style={[s.actIc, { backgroundColor: '#FF2D55' }]}><Icon name="radio" size={22} /></View><Text style={s.actT}>Go Live</Text>
          </Pressable>
        </View>
        <Text style={s.hint}>{mode === 'video' ? 'Tap to start / stop recording' : 'Tap for photo · hold to record'}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000', zIndex: 50 },
  perm: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  permT: { color: '#fff', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  permS: { color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13 },
  permBtn: { backgroundColor: colors.primary, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 11 },
  permBtnT: { color: '#000', fontWeight: '900' },
  top: { position: 'absolute', top: 44, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF2D55' },
  recT: { color: '#fff', fontWeight: '800' },
  rail: { position: 'absolute', right: 12, top: 100, gap: 16, alignItems: 'center' },
  side: { alignItems: 'center', gap: 3 },
  sideIc: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  sideT: { color: '#fff', fontSize: 11, fontWeight: '700' },
  count: { position: 'absolute', alignSelf: 'center', top: '38%', color: '#fff', fontSize: 96, fontWeight: '900' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 28, backgroundColor: 'rgba(0,0,0,0.25)' },
  strip: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' },
  chipOn: { backgroundColor: colors.primary },
  chipT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  themeH: { color: '#fff', fontWeight: '700', fontSize: 12, paddingHorizontal: 16, paddingTop: 6 },
  theme: { width: 84, alignItems: 'center', gap: 4 },
  themeImg: { width: 84, height: 120, borderRadius: 10, borderWidth: 2, borderColor: colors.primary },
  themeT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: 22, paddingVertical: 8 },
  mode: { color: 'rgba(255,255,255,0.6)', fontWeight: '800' },
  modeOn: { color: '#fff', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 20 },
  act: { alignItems: 'center', gap: 4, width: 70 },
  actIc: { width: 46, height: 46, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  actT: { color: '#fff', fontSize: 12, fontWeight: '700' },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterIn: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' },
  shutterRec: { backgroundColor: '#FF2D55' },
  shutterStop: { width: 30, height: 30, borderRadius: 6 },
  hint: { color: 'rgba(255,255,255,0.7)', textAlign: 'center', fontSize: 12, marginTop: 8 },
});
