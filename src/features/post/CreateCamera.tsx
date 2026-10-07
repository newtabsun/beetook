// Full-screen camera-first create entry: tap = photo, hold = video, upload, Go Live, filters, theme slideshows.
// WYSIWYG: what the preview shows (incl. front-camera mirroring) is exactly what gets saved.
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { uploadAudio } from '../../lib/api';
import type { PickedSound } from '../sound/SoundScreen';
import { DEFAULT_DUET_LAYOUT, DuetLayer, type DuetLayout, type DuetSource } from '../duet/DuetLayer';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Icon, type IconName } from '../../components/Icons';
import { notify } from '../../lib/notify';
import { colors } from '../../theme';
import { BeautyCamera, beautyCameraAvailable, type BeautyCameraHandle } from '../../../modules/beauty-camera';
import { BeautyLayer, FILTERS, FilterLayer } from '../editor/EditTools';
import { DEFAULT_FILTER } from '../editor/motion';
import { ThinSlider } from '../../components/ThinSlider';
import AsyncStorage from '@react-native-async-storage/async-storage';
const BEAUTY_CAM_KEY = 'bee.beautyCamera';
import { DEFAULT_THEME_ID, type MediaEdit } from '../editor/edit';
import { THEMES_105 } from '../editor/themes105';
import type { PostDraft } from './usePosts';

export interface CapturedMedia { kind: PostDraft['kind']; sources: string[]; edit?: MediaEdit }

const MAX_THEME_PHOTOS = 15;
const MAX_VIDEO_SECONDS = 180;
const MIN_VIDEO_MS = 1000;
const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R;
const isWeb = Platform.OS === 'web';
const themeFor = (cats: string[]) => THEMES_105.find((t) => cats.includes(t.cat))?.id ?? DEFAULT_THEME_ID;
const THEMES = [
  { key: 'celebrate', name: 'Celebrate', cats: ['ethio_flag'], img: require('../../../assets/themes/theme-celebrate-1.jpg') },
  { key: 'travel', name: 'Travel', cats: ['exaggerated'], img: require('../../../assets/themes/theme-travel-1.jpg') },
  { key: 'neon', name: 'Neon Night', cats: ['nightclub', 'neon_curtain'], img: require('../../../assets/themes/theme-neon-1.jpg') },
  { key: 'soft', name: 'Soft Love', cats: ['heart_visualizer'], img: require('../../../assets/themes/theme-soft-2.jpg') },
];
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Web: the <video> CameraView renders, plus whether its preview is CSS-mirrored. */
function webPreview(): { video: HTMLVideoElement; mirrored: boolean } | null {
  if (!isWeb || typeof document === 'undefined') return null;
  const video = document.querySelector('#create-camera video') as HTMLVideoElement | null;
  if (!video || !video.videoWidth) return null;
  return { video, mirrored: getComputedStyle(video).transform.startsWith('matrix(-1') };
}

/** Full-resolution still that matches the on-screen preview orientation. */
function captureWeb({ video, mirrored }: { video: HTMLVideoElement; mirrored: boolean }): string {
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  if (mirrored) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.95);
}

export function CreateCamera({ onMedia, onLive, onClose, sound: routeSound, onClearSound, duet, onClearDuet }: {
  onMedia: (m: CapturedMedia) => void; onLive: () => void; onClose: () => void; sound?: PickedSound | null; onClearSound?: () => void;
  duet?: DuetSource | null; onClearDuet?: () => void;
}) {
  const [duetLayout, setDuetLayout] = useState<DuetLayout>(DEFAULT_DUET_LAYOUT);
  const [duetDur, setDuetDur] = useState(0);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [fileSound, setFileSound] = useState<PickedSound | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const sound = routeSound ?? fileSound;
  const silentMic = !!sound || !!duet;
  const music = useAudioPlayer(sound?.url ?? null);
  const musicSt = useAudioPlayerStatus(music);
  const musicReady = !sound || !!musicSt?.isLoaded;
  const pickAudio = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    const a = r.canceled ? null : r.assets?.[0];
    if (!a) return;
    setAudioBusy(true); notify('Uploading audio…');
    try {
      const url = await uploadAudio(a.uri, a.name, (a as unknown as { file?: Blob }).file ?? null);
      setFileSound({ id: '', url, title: a.name });
      notify(`Audio added: ${a.name}`);
    } catch (e) { notify('Audio upload failed', (e as Error).message); } finally { setAudioBusy(false); }
  };
  const clearSound = () => { if (routeSound) onClearSound?.(); else setFileSound(null); };
  useEffect(() => { try { music.pause(); music.loop = false; } catch { /* noop */ } }, [music]);
  useEffect(() => () => { try { music.pause(); } catch { /* released */ } }, [music]);
  const cam = useRef<CameraView>(null);
  const bcam = useRef<BeautyCameraHandle>(null);
  const [camFail, setCamFail] = useState(false);
  /** Android GPU camera: beauty + filter are already in the captured pixels (no second bake). */
  const [beautyCamOn, setBeautyCamOn] = useState(true);
  const [diag, setDiag] = useState('');
  useEffect(() => { void AsyncStorage.getItem(BEAUTY_CAM_KEY).then((v) => { if (v === '0') setBeautyCamOn(false); }); }, []);
  const toggleBeautyCam = () => setBeautyCamOn((v) => { const n = !v; void AsyncStorage.setItem(BEAUTY_CAM_KEY, n ? '1' : '0'); if (n) setCamFail(false); return n; });
  const useNative = beautyCameraAvailable && beautyCamOn && !camFail;
  const [perm, askPerm] = useCameraPermissions();
  const [mic, askMic] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<'off' | 'on' | 'auto'>('off');
  const [timer, setTimer] = useState(0);
  const [count, setCount] = useState(0);
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [beauty, setBeauty] = useState(0.7);
  const [panel, setPanel] = useState<'none' | 'filters' | 'themes'>('none');
  const [mode, setMode] = useState<'picture' | 'video'>(duet ? 'video' : 'picture');
  const [camMode, setCamMode] = useState<'picture' | 'video'>(duet ? 'video' : 'picture');
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const phase = useRef<'idle' | 'starting' | 'rec'>('idle');
  const stopWanted = useRef(false);
  const startedAt = useRef(0);
  const webRec = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const ready = useRef<(() => void) | null>(null);
  const maxSecs = (): number => (duet && duetDur > 0.5 ? Math.min(MAX_VIDEO_SECONDS, duetDur) : sound && music.duration > 0.5 ? Math.min(MAX_VIDEO_SECONDS, music.duration) : MAX_VIDEO_SECONDS);
  const recLen = (): number => Math.min(maxSecs(), (Date.now() - startedAt.current) / 1000);

  useEffect(() => { if (phase.current === 'idle') setCamMode(mode); }, [mode]);
  useEffect(() => () => { if (tick.current) clearInterval(tick.current); }, []);

  const edit = (extra?: MediaEdit): MediaEdit | undefined => {
    const e = { ...(filter !== 'none' && !useNative ? { filter } : {}), ...(beauty > 0 && !useNative ? { beauty } : {}), ...(sound && !duet ? { ...(sound.id ? { soundId: sound.id } : { mix: true, muted: true }), soundUrl: sound.url, soundTitle: sound.title } : {}),
      ...(duet ? { duet: { ...duet, ...duetLayout }, ...(duet.soundId ? { soundId: duet.soundId } : {}) } : {}), ...extra };
    return Object.keys(e).length ? e : undefined;
  };
  const countdown = async () => {
    for (let i = timer; i > 0; i--) { setCount(i); await sleep(1000); }
    setCount(0);
  };

  const takePhoto = async () => {
    if (phase.current !== 'idle') return;
    await countdown();
    try {
      const web = webPreview();
      if (web) { onMedia({ kind: 'photos', sources: [captureWeb(web)], edit: edit() }); return; }
      if (useNative) {
        if (!bcam.current) throw new Error('Camera is not ready yet.');
        const uri = await bcam.current.takePicture(flash !== 'off');
        onMedia({ kind: 'photos', sources: [uri], edit: edit() }); return;
      }
      if (!cam.current) throw new Error('Camera is not ready yet.');
      const p = await cam.current.takePictureAsync({ quality: 1, exif: false });
      if (!p?.uri) throw new Error('No photo was saved.');
      onMedia({ kind: 'photos', sources: [p.uri], edit: edit() });
    } catch (e) { notify('Could not take photo', (e as Error).message); }
  };

  const finishStop = () => {
    if (isWeb) { if (webRec.current?.state === 'recording') webRec.current.stop(); } else if (useNative) bcam.current?.stop(); else cam.current?.stopRecording();
  };
  const stopRec = () => {
    if (phase.current === 'starting') { stopWanted.current = true; return; }
    if (phase.current !== 'rec') return;
    setTimeout(finishStop, Math.max(0, MIN_VIDEO_MS - (Date.now() - startedAt.current)));
  };
  const begin = () => {
    phase.current = 'rec';
    if (sound) { music.pause(); void music.seekTo(0).then(() => { if (phase.current === 'rec') music.play(); }); }
    startedAt.current = Date.now();
    setRecording(true); setSecs(0);
    tick.current = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setSecs(s);
      if (s >= maxSecs()) finishStop();
    }, 200);
    if (stopWanted.current) stopRec();
  };

  const recordNative = async (hold: boolean) => {
    if (!silentMic && !mic?.granted && !(await askMic()).granted) throw new Error('Microphone access was denied. Allow it in Settings to record video.');
    if (useNative) {
      if (!bcam.current) throw new Error('Camera is not ready yet.');
      const np = bcam.current.record(silentMic, maxSecs());
      begin();
      const uri = await np;
      const nlen = recLen();
      onMedia({ kind: 'video', sources: [uri], edit: edit(silentMic ? { soundDuration: nlen } : undefined) });
      return;
    }
    if (camMode !== 'video') {
      const wait = new Promise<void>((res) => { ready.current = res; setTimeout(res, 1500); });
      setCamMode('video');
      await wait;
    }
    if (!cam.current) throw new Error('Camera is not ready yet.');
    const p = cam.current.recordAsync({ maxDuration: Math.ceil(maxSecs()) });
    begin();
    const v = await p;
    const len = recLen();
    if (hold) setCamMode('picture');
    if (!v?.uri) throw new Error('No video was saved.');
    onMedia({ kind: 'video', sources: [v.uri], edit: edit(silentMic ? { soundDuration: len } : undefined) });
  };

  const recordWeb = async () => {
    const web = webPreview();
    const stream = web?.video.srcObject as MediaStream | null | undefined;
    if (!web || !stream) throw new Error('Camera is not ready yet.');
    if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video.');
    const tracks = [...stream.getVideoTracks()];
    let audio: MediaStream | null = null;
    try {
      // With a picked sound the mic is not recorded (playback uses the sound), so there is no echo/overlap.
      if (!silentMic) { audio = await navigator.mediaDevices.getUserMedia({ audio: true }); tracks.push(...audio.getAudioTracks()); }
    } catch { notify('Microphone blocked', 'Recording without sound. Allow the microphone to include audio.'); }
    const mimeType = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(new MediaStream(tracks), { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 8_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise<void>((res, rej) => { rec.onstop = () => res(); rec.onerror = () => rej(new Error('Recording failed.')); });
    webRec.current = rec;
    rec.start(250);
    begin();
    let len = 0;
    try { await done; len = recLen(); } finally { audio?.getTracks().forEach((t) => t.stop()); webRec.current = null; }
    const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
    if (!blob.size) throw new Error('No video was captured.');
    // The recorder captures the raw stream; flipH reproduces the mirrored preview the user saw.
    onMedia({ kind: 'video', sources: [URL.createObjectURL(blob)], edit: edit({ ...(web.mirrored ? { flipH: true } : {}), ...(silentMic ? { soundDuration: len } : {}) }) });
  };

  const startRec = async (hold: boolean) => {
    if (phase.current !== 'idle') return;
    phase.current = 'starting';
    stopWanted.current = false;
    try {
      for (let i = 0; i < 50 && sound && !music.isLoaded; i++) await sleep(100);
      if (sound && !music.isLoaded) throw new Error("Audio isn't ready yet — tap Retry or pick it again.");
      if (!hold) await countdown();
      if (isWeb) await recordWeb(); else await recordNative(hold);
    } catch (e) {
      notify('Could not record video', (e as Error).message || 'Please try again.');
      if (hold) setCamMode('picture');
    } finally {
      if (tick.current) clearInterval(tick.current);
      tick.current = null;
      phase.current = 'idle';
      stopWanted.current = false;
      setRecording(false); try { music.pause(); } catch { /* noop */ }; setSecs(0);
    }
  };

  const upload = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: MAX_THEME_PHOTOS, quality: 1 });
    if (r.canceled || !r.assets.length) return;
    const vid = r.assets.find((a) => a.type === 'video');
    if (vid) { onMedia({ kind: 'video', sources: [vid.uri], edit: edit() }); return; }
    if (r.assets.length > MAX_THEME_PHOTOS) notify(`Only the first ${MAX_THEME_PHOTOS} photos were used`);
    onMedia({ kind: 'photos', sources: r.assets.slice(0, MAX_THEME_PHOTOS).map((a) => a.uri), edit: edit() });
  };

  const useTheme = async (t: (typeof THEMES)[number]) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_THEME_PHOTOS, quality: 1 });
    if (r.canceled || !r.assets.length) return;
    if (r.assets.length > MAX_THEME_PHOTOS) notify(`Only the first ${MAX_THEME_PHOTOS} photos were used`);
    onMedia({ kind: 'photos', sources: r.assets.slice(0, MAX_THEME_PHOTOS).map((a) => a.uri), edit: edit({ themeId: themeFor(t.cats), seconds: 2 }) });
  };

  const css = FILTERS.find((f) => f.id === filter)?.css;
  const Side = ({ icon, label, on, onPress }: { icon: IconName; label: string; on?: boolean; onPress: () => void }) => (
    <Pressable accessibilityLabel={label} onPress={onPress} style={s.side} disabled={recording && label !== 'Flash'}>
      <View style={[s.sideIc, on && { backgroundColor: colors.primary }]}><Icon name={icon} size={20} color={on ? '#000' : '#fff'} /></View>
      <Text style={s.sideT}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={s.root}>
      {perm?.granted ? (
        useNative ? (
          <BeautyCamera ref={bcam} style={StyleSheet.absoluteFill} beauty={beauty} filter={filter} facing={facing === 'front' ? 'front' : 'back'}
            torch={recording && flash === 'on'} onDiag={setDiag} onError={(m) => { setCamFail(true); notify('Beauty camera unavailable', m); }} />
        ) : <View nativeID="create-camera" style={[StyleSheet.absoluteFill, css ? ({ filter: css } as ViewStyle) : null]}>
          <CameraView ref={cam} mute={silentMic} style={StyleSheet.absoluteFill} facing={facing} mode={camMode} enableTorch={camMode === 'video' && flash === 'on'}
            flash={flash} videoStabilizationMode="off" zoom={0} mirror={facing === 'front'} onCameraReady={() => { ready.current?.(); ready.current = null; }}
            onMountError={(e) => notify('Camera error', e.message)} />
          <FilterLayer id={filter} />
          <BeautyLayer v={beauty} />
        </View>
      ) : (
        <View style={s.perm}>
          <Icon name="camera" size={40} />
          <Text style={s.permT}>Allow camera access to shoot photos and videos</Text>
          <Pressable style={s.permBtn} onPress={() => void askPerm()}><Text style={s.permBtnT}>Allow camera</Text></Pressable>
          <Text style={s.permS}>You can still Upload, Go Live or use a Theme below.</Text>
        </View>
      )}
      {duet && (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {area.w > 0 && <DuetLayer url={duet.url} layout={duetLayout} cw={area.w} ch={area.h} time={recording ? secs : 0} playing={recording}
            onChange={recording ? undefined : setDuetLayout} onDuration={setDuetDur} />}
        </View>
      )}
      <View pointerEvents="none" style={s.scrimTop} />
      <View pointerEvents="none" style={s.scrimBottom} />

      <View style={s.top}>
        <Pressable accessibilityLabel="Close" onPress={onClose} disabled={recording} style={s.close}><Icon name="x" size={22} /></Pressable>
        {recording && <View style={s.rec}><View style={s.recDot} /><Text style={s.recT}>{fmt(secs)} / {fmt(maxSecs())}</Text></View>}
        {sound ? (
          <Pressable testID="camera-sound-chip" onPress={recording ? undefined : clearSound} style={s.soundChip}>
            <Icon name="music" size={13} color="#000" /><Text numberOfLines={1} style={s.soundChipT}>{sound.title}</Text>{!recording && <Icon name="x" size={12} color="#000" />}
          </Pressable>
        ) : duet ? (
          <Pressable testID="camera-duet-chip" onPress={recording ? undefined : onClearDuet} style={s.soundChip}>
            <Icon name="columns" size={13} color="#000" /><Text numberOfLines={1} style={s.soundChipT}>Duet with @{duet.username}</Text>{!recording && <Icon name="x" size={12} color="#000" />}
          </Pressable>
        ) : null}
        <View style={{ width: 44 }} />
      </View>

      <View style={s.rail}>
        <Side icon="rotateR" label="Flip" onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} />
        <Side icon={flash === 'off' ? 'flashOff' : 'flash'} label={flash === 'auto' ? 'Auto' : flash === 'on' ? 'Flash on' : 'Flash off'} on={flash !== 'off'} onPress={() => setFlash((v) => (v === 'off' ? 'on' : v === 'on' ? 'auto' : 'off'))} />
        <Side icon="clock" label={timer ? `${timer}s` : 'Timer'} on={!!timer} onPress={() => setTimer((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))} />
        <Side icon="sparkles" label="Filters" on={panel === 'filters'} onPress={() => setPanel((p) => (p === 'filters' ? 'none' : 'filters'))} />
        {beautyCameraAvailable && <Side icon="camera" label={beautyCamOn && !camFail ? 'Beauty cam on' : 'Beauty cam off'} on={beautyCamOn && !camFail} onPress={toggleBeautyCam} />}
        {!duet && <Side icon="music" label={audioBusy ? 'Uploading' : sound ? (musicReady ? 'Audio ✓' : 'Loading') : 'Audio'} on={!!sound} onPress={() => (audioBusy ? undefined : void pickAudio())} />}
      </View>

      {useNative && !!diag && <Text pointerEvents="none" style={s.diag}>{diag}</Text>}
      {count > 0 && <Text style={s.count}>{count}</Text>}

      <View style={s.bottom}>
        {panel === 'filters' && !recording && (
          <ThinSlider value={beauty} onChange={setBeauty} />
        )}
        {panel === 'filters' && !recording && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
            {FILTERS.map((f) => (
              <Pressable key={f.id} onPress={() => setFilter(f.id)} style={[s.chip, filter === f.id && s.chipOn]}>
                <Text style={[s.chipT, filter === f.id && { color: '#000' }]}>{f.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {panel === 'themes' && !recording && (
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
        {!recording && !duet && (
          <View style={s.modes}>
            {(['picture', 'video'] as const).map((m) => (
              <Pressable key={m} onPress={() => setMode(m)} style={s.modeBtn}><Text style={[s.mode, mode === m && s.modeOn]}>{m === 'picture' ? 'Photo' : 'Video'}</Text></Pressable>
            ))}
          </View>
        )}
        <View style={s.row}>
          <Pressable accessibilityLabel="Upload" onPress={() => void upload()} disabled={recording || !!duet} style={[s.act, (recording || !!duet) && { opacity: 0 }]}>
            <View style={s.actIc}><Icon name="image" size={22} /></View><Text style={s.actT}>Upload</Text>
          </Pressable>
          <Pressable accessibilityLabel={recording ? 'Stop recording' : mode === 'video' ? 'Record video' : 'Take photo'} disabled={!perm?.granted}
            delayLongPress={300}
            onPress={() => { if (recording) stopRec(); else if (mode === 'video') void startRec(false); else void takePhoto(); }}
            onLongPress={() => { if (mode === 'picture') void startRec(true); }}
            onPressOut={() => { if (mode === 'picture' && phase.current !== 'idle') stopRec(); }}
            style={[s.shutter, !perm?.granted && { opacity: 0.4 }]}>
            <Svg width={96} height={96} style={StyleSheet.absoluteFill}>
              <Circle cx={48} cy={48} r={RING_R} stroke={recording ? 'rgba(255,255,255,0.35)' : '#fff'} strokeWidth={5} fill="none" />
              {recording && (
                <Circle cx={48} cy={48} r={RING_R} stroke="#FF2D55" strokeWidth={5} fill="none" strokeLinecap="round"
                  strokeDasharray={`${RING_C}`} strokeDashoffset={RING_C * (1 - Math.min(1, secs / maxSecs()))} transform="rotate(-90 48 48)" />
              )}
            </Svg>
            <View style={[s.shutterIn, mode === 'video' && s.shutterRec, recording && s.shutterStop]} />
          </Pressable>
          <Pressable accessibilityLabel="Go Live" onPress={onLive} disabled={recording} style={[s.act, recording && { opacity: 0 }]}>
            <View style={[s.actIc, { backgroundColor: '#FF2D55' }]}><Icon name="radio" size={22} /></View><Text style={s.actT}>Go Live</Text>
          </Pressable>
        </View>
        <Text style={s.hint}>{recording ? 'Recording… tap / release to stop' : mode === 'video' ? 'Tap to start · tap again to stop' : 'Tap for photo · hold to record'}</Text>
      </View>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } };
const s = StyleSheet.create({
  diag: { position: 'absolute', top: 100, left: 8, right: 70, color: '#0f0', fontSize: 10, backgroundColor: 'rgba(0,0,0,0.55)', padding: 4 },
  soundChip: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 200, backgroundColor: '#FFA500', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  soundChipT: { color: '#000', fontWeight: '800', fontSize: 12, flexShrink: 1 },
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000', zIndex: 50 },
  perm: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  permT: { color: '#fff', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  permS: { color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13 },
  permBtn: { backgroundColor: colors.primary, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 11 },
  permBtnT: { color: '#000', fontWeight: '900' },
  scrimTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 130, backgroundColor: 'rgba(0,0,0,0.28)' },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 230, backgroundColor: 'rgba(0,0,0,0.32)' },
  top: { position: 'absolute', top: 44, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF2D55' },
  recT: { color: '#fff', fontWeight: '800' },
  rail: { position: 'absolute', right: 10, top: 104, gap: 14, alignItems: 'center' },
  side: { alignItems: 'center', gap: 3, minWidth: 48 },
  sideIc: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  sideT: { color: '#fff', fontSize: 11, fontWeight: '700', ...shadow },
  count: { position: 'absolute', alignSelf: 'center', top: '38%', color: '#fff', fontSize: 96, fontWeight: '900', ...shadow },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 28 },
  strip: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.55)' },
  chipOn: { backgroundColor: colors.primary },
  chipT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  themeH: { color: '#fff', fontWeight: '700', fontSize: 12, paddingHorizontal: 16, paddingTop: 6, ...shadow },
  theme: { width: 84, alignItems: 'center', gap: 4 },
  themeImg: { width: 84, height: 120, borderRadius: 10, borderWidth: 2, borderColor: colors.primary },
  themeT: { color: '#fff', fontSize: 12, fontWeight: '800', ...shadow },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 4 },
  modeBtn: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  mode: { color: 'rgba(255,255,255,0.6)', fontWeight: '800', ...shadow },
  modeOn: { color: '#fff', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 20 },
  act: { alignItems: 'center', gap: 4, width: 70 },
  actIc: { width: 48, height: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  actT: { color: '#fff', fontSize: 12, fontWeight: '700', ...shadow },
  shutter: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  shutterIn: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#fff' },
  shutterRec: { backgroundColor: '#FF2D55' },
  shutterStop: { width: 32, height: 32, borderRadius: 7, backgroundColor: '#FF2D55' },
  hint: { color: 'rgba(255,255,255,0.8)', textAlign: 'center', fontSize: 12, marginTop: 6, ...shadow },
});
