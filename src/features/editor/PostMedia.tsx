// Renders a post's media with every edit applied (filters/adjust/crop/text/stickers/overlays/transitions, trim/speed/sound, 105 photo themes).
import { useAudioPlayer } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { createElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../components/Icons';
import { useAudible } from '../../lib/media';
import { getNetwork, lowQuality, markDataSaverNoticeSeen, useDataSaverNoticeSeen, useEffectiveDataSaver, whenGood } from '../../lib/network';
import { Image as ExpoImage } from 'expo-image';
import { forgetSaved, isCacheable, markSaved, playerSource, savedAddress } from '../../lib/offline';
import { isHealthy, setPlayHealth } from '../../lib/playHealth';
import { isStream, lineSample, lineSpeed, lineStalled, playAddress, stepOf, withStep } from '../../lib/videoQuality';
import { isLowMemoryDevice } from '../../lib/device';
import { applyGain, useSlideshowAudio } from '../../lib/slideAudio';
import { colors } from '../../theme';
import { DuetPlayer, type DuetEdit } from '../duet/DuetLayer';
import type { MediaEdit } from './edit';
import { Scene, type SceneProps } from '../studio/Scene';
import { clipsOf, isEdited, lengthOf, photoClips, sceneAt, upgrade } from '../studio/model';
import { Walker } from '../studio/walker';

type VideoProps = { poster?: string | null; uri: string; edit?: MediaEdit; width: number; height: number; onProgress?: (now: number, dur: number) => void; sound?: boolean; active?: boolean; onPaused?: (p: boolean) => void;
  /** Seek request in seconds of the finished video; a new object triggers a seek. */ seekTo?: { t: number } | null;
  /** Editor: stands still. */ hold?: boolean;
  /** Editor: whole frame visible, no tap and seek bar, movable texts, extra views. */ stage?: Pick<SceneProps, 'marks' | 'children' | 'still'>;
  /** Length of the source file, once known. */ onSource?: (dur: number) => void;
  /** Other video of a duet. */ other?: ReactNode; otherAspect?: number;
  /** Plays muted without taking audio ownership (thumbnail-size previews). */ silent?: boolean;
  /** Feed playback: network failures show no text and recover automatically. */ feed?: boolean;
  /** Continue here after the player was reopened (seconds of the finished video). */ resumeAt?: number;
  /** Everything up to `end` has arrived from the start without a gap (native). */ onBuffered?: (end: number, dur: number) => void;
  /** The person jumped forward: part of the video may never have been loaded. */ onSkip?: () => void;
  onBroken?: () => void };

/** Edits that must follow the video clock closely (effects, texts, cuts, speed, added sound, duet). */
const isTimed = (e: MediaEdit) => !!(e.fx?.length || e.overlays?.some((o) => o.start != null || o.end != null || (o.anim && o.anim !== 'none'))
  || e.segments?.length || e.trimStart || e.trimEnd || (e.speed && e.speed !== 1) || e.soundUrl || e.duet);

/** Edit + length of the file → clips. Everything after this counts in seconds of the finished video. */
function useTimeline(edit: MediaEdit | undefined, dur: number) {
  return useMemo(() => { const e = upgrade(edit, dur); return { e, clips: dur > 0 ? clipsOf(e, dur) : [], plain: !isEdited(e), timed: isTimed(e) }; }, [edit, dur]);
}
/** The video with everything on it. An untouched video is shown directly: sharper and lighter than through the 360 x 640 stage. */
function Frame({ line, t, width, height, still, stage, other, otherAspect, ui, media }: { line: ReturnType<typeof useTimeline>; t: number; width: number; height: number; still?: string | null; stage?: VideoProps['stage']; other?: ReactNode; otherAspect?: number; ui?: ReactNode; media: SceneProps['media'] }) {
  if (line.plain && !stage) return <View style={{ width, height, overflow: 'hidden', backgroundColor: '#000' }}>{media(0, width, height, 'cover')}{ui}</View>;
  return <View style={{ width, height }}><Scene edit={line.e} clips={line.clips.length ? line.clips : clipsOf({}, 1)} t={t} width={width} height={height} contain={!!stage} still={still} other={other} otherAspect={otherAspect} media={media} {...stage} />{ui}</View>;
}

/** Shared sound state: first user gesture on web unlocks sound for every video. */
let globalSound = Platform.OS !== 'web';
const soundSubs = new Set<(on: boolean) => void>();
export function setGlobalSound(on: boolean) { globalSound = on; soundSubs.forEach((f) => f(on)); }
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const unlock = () => { setGlobalSound(true); document.removeEventListener('pointerdown', unlock, true); };
  document.addEventListener('pointerdown', unlock, true);
}
function useSound(forceOn?: boolean) {
  const [on, setOn] = useState(forceOn || globalSound);
  useEffect(() => { const f = (v: boolean) => setOn(v); soundSubs.add(f); return () => { soundSubs.delete(f); }; }, []);
  return [on, (v: boolean) => { setOn(v); setGlobalSound(v); }] as const;
}

const fmtT = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Tap = pause/play; bottom bar drag = seek (claims the responder so the feed list doesn't swipe). */
function Controls({ width, now, dur, paused, onToggle, onSeek, tap }: { width: number; now: number; dur: number; paused: boolean; onToggle: () => void; onSeek: (t: number) => void; tap: boolean }) {
  const [drag, setDrag] = useState<number | null>(null);
  const barW = width - 24;
  const at = (x: number) => Math.max(0, Math.min(dur, (x / barW) * dur));
  const shown = drag ?? now;
  return (
    <>
      {tap && <Pressable testID="video-tap" accessibilityLabel={paused ? 'Play' : 'Pause'} onPress={onToggle} style={StyleSheet.absoluteFill}>
        {paused && <View style={s.play}><Icon name="play" size={34} /></View>}
      </Pressable>}
      {dur > 0 && (
        <View testID="video-scrub" style={s.scrub} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => setDrag(at(e.nativeEvent.locationX))}
          onResponderMove={(e) => setDrag(at(e.nativeEvent.locationX))}
          onResponderRelease={(e) => { onSeek(at(e.nativeEvent.locationX)); setDrag(null); }}>
          {drag !== null && <Text style={s.time}>{fmtT(shown)} / {fmtT(dur)}</Text>}
          <View pointerEvents="none" style={[s.track, drag !== null && { height: 6 }]}><View style={[s.fill, { width: `${Math.min(100, (shown / dur) * 100)}%` }]} /></View>
        </View>
      )}
    </>
  );
}

/** Web: native <video> element; a rAF loop enforces trim, speed ramps and feeds time to timed FX/overlays. */
function WebVideo({ uri, edit, width, height, onProgress, sound, active = true, onPaused, seekTo, poster, feed, resumeAt, hold, stage, onSource, other, otherAspect }: VideoProps) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  // Feed: a failed load silently reloads once the connection is good again (the parent shows the spinner).
  useEffect(() => { if (!feed || !failed) return undefined; return whenGood(() => { setFailed(false); setRetry((n) => n + 1); }); }, [feed, failed]);
  const ref = useRef<HTMLVideoElement | null>(null);
  const [soundOn] = useSound(sound);
  const [now, setNow] = useState(0);
  const [dur, setDur] = useState(0);
  const [stopped, setPaused] = useState(false);
  const paused = stopped || !!hold;
  const line = useTimeline(edit, dur);
  const total = lengthOf(line.clips);
  useEffect(() => { if (dur > 0) onSource?.(dur); }, [dur]); // eslint-disable-line react-hooks/exhaustive-deps
  const walk = useRef(new Walker());
  const cfg = useRef({ line, onProgress, volume: 1 });
  cfg.current = { line, onProgress, volume: edit?.volume ?? 1 };
  const activeRef = useRef(active);
  activeRef.current = active;
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const holdRef = useRef(paused);
  holdRef.current = paused;
  const begin = useRef(resumeAt ?? 0);
  useEffect(() => { begin.current = resumeAt ?? 0; }, [retry]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (!active) { v.pause(); v.muted = true; return; }
    v.muted = !!edit?.muted || !soundOn;
    applyGain(v, edit?.volume ?? 1);
    if (!paused) void v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); }); else v.pause();
  }, [edit?.muted, edit?.volume, soundOn, paused, active]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    if (activeRef.current) void v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); });
    let raf = 0;
    let last = -1;
    let gain = -1;
    const loop = () => {
      // Off-screen <video> elements are paused: skip the per-frame work entirely.
      if (!activeRef.current) { raf = requestAnimationFrame(loop); return; }
      const { line: L, onProgress: cb, volume } = cfg.current;
      const d = Number.isFinite(v.duration) ? v.duration : 0;
      setDur((o) => (o === d ? o : d));
      if (d > 0 && L.clips.length) {
        if (begin.current > 0) { v.currentTime = walk.current.seek(L.clips, begin.current); begin.current = 0; }
        const w = walk.current.step(L.clips, v.currentTime, d);
        if (w.seek != null) { v.currentTime = w.seek; if (v.paused && !holdRef.current) void v.play().catch(() => undefined); }
        const c = w.clip!;
        if (Math.abs(v.playbackRate - c.sp) > 0.01) v.playbackRate = Math.min(16, Math.max(0.1, c.sp));
        if (c.vol !== gain) { gain = c.vol; applyGain(v, volume * gain); }
        if (Math.abs(w.t - last) > (L.timed ? 0.015 : 0.25) || w.seek != null) {
          last = w.t;
          setNow(last);
          if (feedRef.current) { const b = v.buffered; setPlayHealth(isHealthy(v.currentTime, b.length ? b.end(b.length - 1) : 0, d)); }
        }
        cb?.(w.t, lengthOf(L.clips));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [uri, retry]);
  useEffect(() => { const v = ref.current; return () => { if (v) { v.pause(); v.muted = true; v.removeAttribute('src'); v.load(); } }; }, []);
  const toggle = () => {
    const v = ref.current; if (!v) return;
    if (v.paused) { setPaused(false); onPaused?.(false); void v.play().catch(() => undefined); } else { v.pause(); setPaused(true); onPaused?.(true); }
  };
  const seek = (t: number) => { const v = ref.current; if (v && line.clips.length) { v.currentTime = walk.current.seek(line.clips, t); setNow(t); } else begin.current = t; };
  useEffect(() => { if (seekTo) seek(seekTo.t); }, [seekTo]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Frame line={line} t={now} width={width} height={height} still={poster} stage={stage} other={other} otherAspect={otherAspect} ui={stage ? null : <>
      <Controls width={width} now={now} dur={total} paused={paused} onToggle={toggle} onSeek={seek} tap={width > 120} />
      {failed && !feed && (
        <Pressable onPress={() => { setFailed(false); setRetry((n) => n + 1); }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>This video can't be played</Text>
          <Text style={{ color: '#FFA500', fontWeight: '800', marginTop: 6 }}>Tap to retry</Text>
        </Pressable>
      )}
    </>} media={(_i, w, h, fit) => createElement('video', { ref, src: uri, key: `${uri}#${retry}`, crossOrigin: /^https?:/.test(uri) ? 'anonymous' : undefined, autoPlay: !hold, muted: true, loop: true, playsInline: true, preload: 'auto', poster: poster ?? undefined, onError: () => setFailed(true), onPlaying: () => setFailed(false), style: { width: w, height: h, objectFit: fit, background: fit === 'cover' ? '#000' : 'transparent', display: 'block' } })} />
  );
}

/** "Use this sound": the video's own audio is muted and the picked sound loops in sync with video time. */
function SoundVideo(props: VideoProps & { soundUrl: string }) {
  const { soundUrl, edit, onProgress } = props;
  const audio = useAudioPlayer(soundUrl);
  const [soundOn] = useSound(props.sound);
  const last = useRef(-1);
  const userPaused = useRef(false);
  const onPaused = (p: boolean) => { userPaused.current = p; props.onPaused?.(p); if (p) { try { audio.pause(); } catch { /* released */ } } };
  useEffect(() => { audio.loop = false; audio.muted = !soundOn; }, [audio, soundOn]);
  useEffect(() => () => { try { audio.pause(); } catch { /* released */ } }, [audio]);
  useEffect(() => { if (props.active === false) { try { audio.pause(); } catch { /* released */ } } }, [audio, props.active]);
  const sync = (now: number, dur: number) => { try { syncRaw(now, dur); } catch { /* released */ } };
  const syncRaw = (now: number, dur: number) => {
    if (props.active === false) { if (audio.playing) audio.pause(); return; }
    onProgress?.(now, dur);
    if (userPaused.current) { if (audio.playing) audio.pause(); return; }
    const ad = audio.duration || 0;
    // Sound is cut at the recorded length (or its own end); never loops on its own — after that it stays silent.
    const end = Math.min(edit?.soundDuration ? (edit.soundStart ?? 0) + edit.soundDuration : Infinity, ad > 0 ? ad : Infinity);
    const target = now + (edit?.soundStart ?? 0);
    const jumped = last.current >= 0 && (now < last.current - 0.3 || now - last.current > 0.6);
    const paused = now === last.current;
    last.current = now;
    if (paused || target >= end - 0.05) { if (audio.playing) audio.pause(); return; }
    if (jumped || Math.abs(audio.currentTime - target) > 0.8) void audio.seekTo(target);
    if (!audio.playing) audio.play();
  };
  return <Base {...props} edit={{ ...edit, muted: true }} onProgress={sync} onPaused={onPaused} />;
}

/** Editor-added sound: original video audio stays (own mute/volume), the added file loops on the video clock. */
function MixVideo(props: VideoProps & { soundUrl: string }) {
  const { soundUrl, edit, onProgress } = props;
  const [soundOn] = useSound(props.sound);
  const [userPaused, setUserPaused] = useState(false);
  const [stalled, setStalled] = useState(false);
  const run = props.active !== false && !props.hold && !userPaused && !stalled;
  const [quiet, setQuiet] = useState(1); // fade-out at the end
  const audio = useSlideshowAudio(soundUrl, run, !soundOn, (edit?.soundVolume ?? 1) * quiet, edit?.soundLoop !== false && !edit?.soundDuration);
  const last = useRef({ t: -1, at: 0 });
  const sync = (now: number, dur: number) => {
    onProgress?.(now, dur);
    const ms = Date.now();
    const moved = now !== last.current.t;
    if (moved) last.current = { t: now, at: ms };
    // Video stopped advancing (buffering / end) for >250ms → hold the added sound too.
    const stall = !moved && ms - last.current.at > 250;
    if (stall !== stalled) setStalled(stall);
    if (!moved || !dur) return;
    // One master clock = the video: the added sound follows the edited timeline and is corrected on drift.
    const fade = edit?.soundFade ?? 0;
    const q = fade > 0 ? Math.max(0, Math.min(1, Math.round(((dur - now) / fade) * 10) / 10)) : 1;
    if (q !== quiet) setQuiet(q);
    const len = audio.length();
    const raw = now + (edit?.soundStart ?? 0);
    const target = len > 0 && edit?.soundLoop !== false ? raw % len : raw;
    const cur = audio.time();
    // expo-audio reports time coarsely; tight thresholds caused audible re-seeks. Only correct real jumps.
    if (cur >= 0 && Math.abs(cur - target) > 0.8 && !(len > 0 && Math.abs(Math.abs(cur - target) - len) < 0.8)) audio.seek(target);
  };
  return <Base {...props} onProgress={sync} onPaused={(pz) => { setUserPaused(pz); props.onPaused?.(pz); }} />;
}

/** Duet: my video and the original on one clock. The original carries the sound; my own is there when the microphone was on. */
function DuetVideo(props: VideoProps & { duet: DuetEdit }) {
  const { duet, onProgress, active = true } = props;
  const [t, setT] = useState(0);
  const [aspect, setAspect] = useState(9 / 16);
  const [userPaused, setUserPaused] = useState(false);
  const sync = (now: number, dur: number) => { onProgress?.(now, dur); setT((o) => (Math.abs(o - now) < 0.1 ? o : now)); };
  const Impl = Platform.OS === 'web' ? WebVideo : NativeVideo;
  return (
    <Impl {...props} onProgress={sync} onPaused={(pz) => { setUserPaused(pz); props.onPaused?.(pz); }} otherAspect={aspect}
      other={<DuetPlayer url={duet.url} time={t} playing={active && !props.hold && !userPaused} volume={props.silent ? 0 : duet.vol ?? 1} onMeta={(_d, a) => setAspect(a)} />} />
  );
}

/** The picture without added sound. */
function Base(p: VideoProps) {
  if (p.edit?.duet) return <DuetVideo {...p} duet={p.edit.duet} />;
  return Platform.OS === 'web' ? <WebVideo {...p} /> : <NativeVideo {...p} />;
}
function VideoImpl(p: VideoProps) {
  if (p.edit?.soundUrl && p.edit.mix && !p.silent) return <MixVideo {...p} soundUrl={p.edit.soundUrl} />;
  if (p.edit?.soundUrl && !p.silent) return <SoundVideo {...p} soundUrl={p.edit.soundUrl} />;
  return <Base {...p} />;
}

/** One line per event in the phone's log (adb logcat): what was opened in which quality, stalls, what is complete offline. */
const note = (what: string, uri: string, more = '') => { if (Platform.OS !== 'web') console.info(`[video] ${what} ${uri.replace(/^https?:\/\/[^/]+\//, '').slice(0, 12)} q${stepOf(uri)} ${more}`); };
/** No progress for this long → show the loading spinner. */
const SPIN_MS = 1200;
/** No progress for this long → the line cannot carry this quality. The first picture gets longer: on a slow line opening the
 * video takes several round trips, and starting over in another quality would only make that longer. */
const FIRST_MS = 7000;
const STALL_MS = 4000;

/** Every video goes through the MediaCoordinator: it plays only while it is the single audible owner.
 * Feed videos also get weak-network handling with no on-screen text: a small spinner while the video is stuck, one quality
 * lower after a stall (continuing at the same second), and automatic reload once the connection is good again. */
export function EditedVideo(props: VideoProps) {
  const want = (props.active ?? true) && !props.silent;
  const audible = useAudible(want);
  const feed = props.width > 120 && !props.stage && !props.silent;
  const saver = useEffectiveDataSaver();
  const native = Platform.OS === 'android' && isStream(props.uri);
  const low = native ? null : lowQuality(props.uri) ?? props.edit?.lowUrl ?? null;
  const [forceLow, setForceLow] = useState(false);
  // Android Stream videos: one address (= one quality) per opened video. What is complete on the phone is played from there.
  const [pick, setPick] = useState(() => (native ? savedAddress(props.uri) ?? playAddress(props.uri, saver) : props.uri));
  const [tapped, setTapped] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [nonce, setNonce] = useState(0);
  const userPaused = useRef(false);
  const stalledRef = useRef(false);
  stalledRef.current = stalled;
  const last = useRef({ t: -1, at: Date.now() });
  const resume = useRef(0);
  const gap = useRef(false);
  const got = useRef(0); // loaded up to this second
  const uri = native ? pick : low && (saver || forceLow) ? low : props.uri;
  const noticeSeen = useDataSaverNoticeSeen();
  const gated = feed && saver && !noticeSeen && !tapped;
  const watching = feed && audible && !gated;
  // Chosen while it was still a neighbour; the line got slower since → open it in the quality that fits now.
  useEffect(() => {
    if (!native || !watching || last.current.t >= 0 || savedAddress(props.uri)) return;
    const now = playAddress(props.uri, saver);
    if (stepOf(now) < stepOf(pick)) setPick(now);
  }, [watching]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!watching) { setStalled(false); setBuffering(false); return undefined; }
    last.current = { t: -1, at: Date.now() };
    const iv = setInterval(() => {
      if (userPaused.current) { setBuffering(false); return; }
      const idle = Date.now() - last.current.at;
      setBuffering(idle > SPIN_MS);
      if (idle > (last.current.t < 0 ? FIRST_MS : STALL_MS)) setStalled(true);
    }, 250);
    return () => clearInterval(iv);
  }, [watching, uri, nonce]);
  // Stalled with internet and a lower quality left → go down one step and continue at the same second.
  // Without internet nothing is changed: what is in the buffer or on the phone stays usable, and we wait.
  useEffect(() => {
    if (!stalled) return;
    note('stall', uri, `at ${resume.current.toFixed(1)}s online=${getNetwork().online}`);
    if (!getNetwork().online) { setWaiting(true); return; }
    if (native) {
      // Enough of it is here already: the phone is busy, not the line. Starting over in another quality would only cost more.
      if (savedAddress(props.uri) || got.current - resume.current > 3) { setStalled(false); last.current.at = Date.now(); return; }
      const i = stepOf(pick);
      lineStalled(pick);
      // The part before this second is missing in the new quality: complete only after one more full round.
      if (i > 0) { if (resume.current > 0) gap.current = true; got.current = 0; setPick(withStep(props.uri, i - 1)); setStalled(false); } else setWaiting(true);
    } else if (low && !forceLow) { setForceLow(true); setStalled(false); } else if (feed) setWaiting(true);
  }, [stalled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Still stalled → wait for a good connection, then reload the video automatically.
  useEffect(() => {
    if (!waiting) return undefined;
    return whenGood(() => { setWaiting(false); if (stalledRef.current) { setStalled(false); setNonce((n) => n + 1); } });
  }, [waiting]);

  // "Complete on this phone": it was loaded or played from the first second to the end with nothing skipped.
  const plain = !props.edit?.segments?.length && !props.edit?.trimStart && !props.edit?.trimEnd && !props.edit?.duet;
  const complete = () => { if (feed && isCacheable(uri) && !savedAddress(props.uri)) { note('complete', uri); markSaved(props.uri, uri); } };
  const onProgress = (now: number, dur: number) => {
    const before = last.current.t;
    if (now !== before) {
      if (before >= 0 && dur > 0 && now < before - 0.5 && before > dur - 1.5 && now < 1.5) { if (!gap.current) complete(); gap.current = false; } // one full round
      last.current = { t: now, at: Date.now() };
      if (before < 0 && watching) note('play', uri, `line=${lineSpeed().toFixed(1)}Mbps saved=${!!savedAddress(props.uri)} online=${getNetwork().online}`);
      if (now > 0) resume.current = now;
      if (buffering) setBuffering(false);
      if (stalled) { setStalled(false); setWaiting(false); }
    }
    props.onProgress?.(now, dur);
  };
  const onBuffered = (end: number, dur: number) => {
    got.current = end;
    if (plain && !gap.current && resume.current < end && end >= dur - 0.3) complete(); };
  // Listed as saved but it cannot be opened without internet: the phone has cleared it.
  const onBroken = () => { if (!getNetwork().online && last.current.t < 0) forgetSaved(props.uri); };
  const onPaused = (pz: boolean) => { userPaused.current = pz; last.current.at = Date.now(); if (pz) setBuffering(false); props.onPaused?.(pz); };
  const base: VideoProps = props.silent ? { ...props, edit: { ...props.edit, muted: true } } : { ...props, active: audible, feed };
  const { width, height, poster } = props;

  if (gated) {
    return (
      <View style={{ width, height, backgroundColor: '#000' }}>
        {poster ? <ExpoImage source={{ uri: poster }} style={{ width, height }} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
        <Pressable testID="poster-play" accessibilityLabel="Play video" onPress={() => { markDataSaverNoticeSeen(); setTapped(true); setNonce((n) => n + 1); }} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={s.play}><Icon name="play" size={34} /></View>
          <Text style={s.hint}>Data Saver is on — tap to play</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ width, height }}>
      <VideoImpl key={`${uri}#${nonce}`} {...base} uri={uri} resumeAt={resume.current} onProgress={onProgress} onPaused={onPaused} onBuffered={onBuffered} onSkip={() => { gap.current = true; }} onBroken={onBroken} />
      {feed && (buffering || stalled) && !userPaused.current && (
        <View testID="video-spinner" pointerEvents="none" style={s.spin}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}
    </View>
  );
}

/** Seconds kept ready ahead: a lot for the video on screen, little for its neighbours, so they do not compete with it. */
const AHEAD = isLowMemoryDevice ? 12 : 20;
const AHEAD_IDLE = 5;
const buffer = (ahead: number, start: number) => ({ preferredForwardBufferDuration: ahead, minBufferForPlayback: start, waitsToMinimizeStalling: true });

function NativeVideo({ uri, edit, width, height, onProgress, sound, active = true, onPaused, seekTo, poster, feed, resumeAt, onBuffered, onSkip, onBroken, hold, stage, onSource, other, otherAspect }: VideoProps) {
  const [shown, setShown] = useState(false);
  const [soundOn] = useSound(sound ?? true);
  const [now, setNow] = useState(0);
  const [dur, setDur] = useState(0);
  const [stopped, setPaused] = useState(false);
  const paused = stopped || !!hold;
  const line = useTimeline(edit, dur);
  const total = lengthOf(line.clips);
  useEffect(() => { if (dur > 0) onSource?.(dur); }, [dur]); // eslint-disable-line react-hooks/exhaustive-deps
  const walk = useRef(new Walker());
  const begin = useRef(resumeAt ?? 0);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const activeRef = useRef(active);
  activeRef.current = active;
  // Videos are cached on disk, so one that was seen is not downloaded again and plays without internet.
  const player = useVideoPlayer(playerSource(uri), (p) => {
    p.loop = true; p.muted = !active; p.volume = 1;
    try { p.bufferOptions = buffer(active ? AHEAD : AHEAD_IDLE, 1); } catch { /* unsupported */ }
    if (resumeAt && line.plain) { try { p.currentTime = resumeAt; begin.current = 0; } catch { /* starts at 0 */ } }
    if (active && !hold) p.play();
  });
  const started = useRef(false);
  // The first picture comes after 1 s of video. Once it runs, a pause for loading ends only with 2.5 s in hand: one short wait
  // instead of play-stop-play-stop.
  useEffect(() => {
    try { player.bufferOptions = buffer(active ? AHEAD : AHEAD_IDLE, started.current ? 2.5 : 1); } catch { /* unsupported */ }
    if (active && feed) setPlayHealth(false);
  }, [player, active, feed]);
  const cfg = useRef({ line, onProgress, onBuffered, onBroken, volume: 1 });
  cfg.current = { line, onProgress, onBuffered, onBroken, volume: edit?.volume ?? 1 };
  const speed = useRef({ b: -1, at: 0 });
  useEffect(() => { player.muted = !active || !!edit?.muted || !soundOn; player.volume = Math.max(0, Math.min(1, edit?.volume ?? 1)); if (!active) player.pause(); }, [player, edit?.muted, edit?.volume, soundOn, active]);
  // Off-screen players do no work; plain videos tick at 4/s, videos with timed edits keep 10/s for sync.
  const timed = line.timed;
  useEffect(() => { try { if (hold) player.pause(); else if (active && !stopped) player.play(); } catch { /* released */ } }, [player, hold]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active) return undefined;
    let gain = -1;
    const t = setInterval(() => {
      try {
        const { line: L, onProgress: cb, onBuffered: got, onBroken: broken, volume } = cfg.current;
        const d = player.duration || 0;
        const cur = player.currentTime || 0;
        if (player.status === 'error') broken?.();
        if (feed && d > 0) {
          const b = Math.max(0, player.bufferedPosition || 0);
          if (!started.current && cur > 0.2) { started.current = true; try { player.bufferOptions = buffer(AHEAD, 2.5); } catch { /* unsupported */ } }
          setPlayHealth(isHealthy(cur, b, d));
          got?.(b, d);
          // Speed of the line: how fast the buffer grows while the player is still filling it.
          const ms = Date.now();
          if (b >= d - 0.4 || b - cur > AHEAD - 5 || b < speed.current.b || speed.current.b < 0) speed.current = { b, at: ms };
          else if (ms - speed.current.at > 2000) { const n = (b - speed.current.b) / ((ms - speed.current.at) / 1000); if (n > 0) lineSample(uri, n); speed.current = { b, at: ms }; }
        }
        setDur((o) => (o === d ? o : d));
        if (!player.playing && !pausedRef.current && activeRef.current && player.status === 'readyToPlay') player.play();
        if (d > 0 && L.clips.length) {
          if (begin.current > 0) { player.currentTime = walk.current.seek(L.clips, begin.current); begin.current = 0; }
          const w = walk.current.step(L.clips, cur, d);
          if (w.seek != null) player.currentTime = w.seek;
          const c = w.clip!;
          if (Math.abs(player.playbackRate - c.sp) > 0.01) player.playbackRate = Math.min(16, Math.max(0.1, c.sp));
          if (c.vol !== gain) { gain = c.vol; player.volume = Math.max(0, Math.min(1, volume * gain)); }
          setNow((o) => (Math.abs(o - w.t) < (L.timed ? 0.015 : 0.2) ? o : w.t));
          cb?.(w.t, lengthOf(L.clips));
        } else cb?.(cur, d);
      } catch { /* player released or not ready */ }
    }, timed ? 40 : 250);
    return () => clearInterval(t);
  }, [player, active, timed]);
  const toggle = () => { if (pausedRef.current) { player.play(); setPaused(false); onPaused?.(false); } else { player.pause(); setPaused(true); onPaused?.(true); } };
  const seek = (t: number) => { if (t > now + 1) onSkip?.(); try { if (line.clips.length) player.currentTime = walk.current.seek(line.clips, t); else begin.current = t; } catch { /* released */ } setNow(t); };
  useEffect(() => { if (seekTo) seek(seekTo.t); }, [seekTo]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Frame line={line} t={now} width={width} height={height} still={poster} stage={stage} other={other} otherAspect={otherAspect}
      ui={stage ? null : <Controls width={width} now={now} dur={total} paused={paused} onToggle={toggle} onSeek={seek} tap={width > 120} />}
      media={(_i, w, h, fit) => (<>
        <VideoView player={player} style={{ width: w, height: h }} contentFit={fit} nativeControls={false} surfaceType="textureView" onFirstFrameRender={() => setShown(true)} />
        {!shown && poster ? <ExpoImage source={{ uri: poster }} style={[StyleSheet.absoluteFill, { width: w, height: h }]} contentFit={fit} cachePolicy="memory-disk" transition={0} /> : null}
      </>)} />
  );
}

/** Warms up the first seconds of an upcoming video without playing it (no sound, not shown).
 * Native: a paused player buffers the start (MP4s go to the disk cache). Web: fetches the first ~1 MB. */
export function VideoPreloader({ uri }: { uri: string }) {
  const saver = useEffectiveDataSaver();
  if (Platform.OS === 'web') return <WebPreload uri={uri} />;
  if (savedAddress(uri)) return null; // already on the phone
  return <NativePreload uri={playAddress(uri, saver)} />;
}
function WebPreload({ uri }: { uri: string }) {
  useEffect(() => {
    const ctl = new AbortController();
    void fetch(uri, { headers: isCacheable(uri) ? { Range: 'bytes=0-1048575' } : {}, signal: ctl.signal }).catch(() => undefined);
    return () => ctl.abort();
  }, [uri]);
  return null;
}
function NativePreload({ uri }: { uri: string }) {
  const player = useVideoPlayer(playerSource(uri), (p) => {
    p.muted = true;
    try { p.bufferOptions = buffer(AHEAD_IDLE, 1); } catch { /* unsupported */ }
  });
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);
  return null;
}

export function PostMedia({ kind, sources, edit, width, height, active = true, poster, ...more }: {
  kind: 'photos' | 'video'; sources: string[]; edit?: MediaEdit; width: number; height: number; active?: boolean; poster?: string | null;
} & Pick<VideoProps, 'onProgress' | 'onSource' | 'seekTo' | 'hold' | 'stage' | 'sound' | 'silent'>) {
  if (kind === 'video') return <EditedVideo uri={sources[0]} edit={edit} width={width} height={height} active={active} poster={poster} {...more} />;
  return <PhotoSlideshow sources={sources} edit={edit} width={width} height={height} active={active} {...more} />;
}

/** Photo post: every photo through the chosen theme with its soundtrack on one shared timeline
 * (photos × seconds). Tap = pause/play, bottom bar drag = seek — same controls as real videos. */
/** Shows the small previews first, then swaps to the full photos once they are downloaded. */
function useProgressivePhotos(sources: string[], thumbs?: string[]): { list: string[]; loading: boolean } {
  const hasThumbs = !!thumbs && thumbs.length === sources.length;
  const remote = sources.some((u) => /^https?:/.test(u));
  const [ready, setReady] = useState(!remote);
  useEffect(() => {
    if (!remote) { setReady(true); return undefined; }
    let dead = false;
    setReady(false);
    // Only the first photo blocks the placeholder; the rest load in the background.
    void Promise.all(sources.slice(0, hasThumbs ? sources.length : 1).map((u) => Image.prefetch(u).catch(() => false))).then(() => { if (!dead) setReady(true); });
    return () => { dead = true; };
  }, [sources, hasThumbs, remote]);
  if (ready) return { list: sources, loading: false };
  return hasThumbs ? { list: thumbs!, loading: false } : { list: sources, loading: true };
}

/** Pictures for Scene; a negative number asks for the blurred background. */
export const photoLayer = (sources: string[]): SceneProps['media'] => (i, w, h, fit) => {
  const uri = sources[i < 0 ? -1 - i : i];
  return uri ? <Image source={{ uri }} style={{ width: w, height: h }} resizeMode={fit} fadeDuration={0} blurRadius={i < 0 && Platform.OS !== 'web' ? 14 : 0} /> : null;
};

function PhotoSlideshow({ sources: full, edit, width, height, active, onProgress, seekTo, hold, stage, silent }: { sources: string[]; edit?: MediaEdit; width: number; height: number; active: boolean } & Pick<VideoProps, 'onProgress' | 'seekTo' | 'hold' | 'stage' | 'silent'>) {
  const { list: sources, loading } = useProgressivePhotos(full, edit?.thumbs);
  const url = edit?.soundUrl && /^https?:/.test(edit.soundUrl) ? edit.soundUrl : null;
  const audible = useAudible(!!url && active && !silent);
  const [soundOn] = useSound();
  const [stopped, setPaused] = useState(false);
  const paused = stopped || !!hold;
  const run = active && !paused;
  const audio = useSlideshowAudio(url, audible && !paused, !soundOn || !!edit?.muted, edit?.soundVolume ?? 1, edit?.v === 2 && edit.soundLoop !== false);
  const e = useMemo(() => upgrade(edit, 0), [edit]);
  const clips = useMemo(() => photoClips(e, full.length), [e, full.length]);
  const dur = lengthOf(clips);
  const from = e.soundStart ?? 0;
  const clock = useRef(0);
  const [now, setNow] = useState(0);
  const report = useRef(onProgress); report.current = onProgress;
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    let prev = Date.now();
    const t = setInterval(() => {
      const n = Date.now();
      if (runRef.current) {
        let next = clock.current + (n - prev) / 1000;
        // The SOUND is the master clock: photos follow it; the audio is never seeked during playback
        // (periodic drift seeks were what chopped the music at photo changes). Only at the end of the
        // last photo does the sound restart with photo 1 (one seek per loop).
        const at = audio.time() - from;
        if (at >= 0 && at < dur && Math.abs(at - next) > 0.15 && Math.abs(at - next) < 2) next = at;
        if (next >= dur) { audio.seek(from); next %= dur; }
        clock.current = next; setNow(next); report.current?.(next, dur);
      }
      prev = n;
    }, 33);
    return () => clearInterval(t);
  }, [dur, from]); // eslint-disable-line react-hooks/exhaustive-deps
  // The sound begins at the chosen second.
  useEffect(() => { if (from > 0 && audible) audio.seek(from + clock.current); }, [from, audible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  const seek = (t: number) => { clock.current = t; setNow(t); audio.seek(from + t); };
  useEffect(() => { if (seekTo) seek(seekTo.t); }, [seekTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const big = width > 120;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    (window as unknown as { __slideshow?: unknown }).__slideshow = active ? { t: clock.current, dur, paused, slide: sceneAt(e, clips, clock.current, true).shots.slice(-1)[0]?.i ?? 0 } : (window as unknown as { __slideshow?: unknown }).__slideshow;
  }
  return (
    <View style={{ width, height }}>
      <Scene edit={e} clips={clips} t={now} photos width={width} height={height} contain={!!stage} media={photoLayer(sources)} {...stage} />
      {big && !stage && <Controls width={width} now={now} dur={dur} paused={paused} onToggle={() => setPaused((p) => !p)} onSeek={seek} tap />}
      {loading && (
        <View testID="photo-loading" pointerEvents="none" style={[StyleSheet.absoluteFill, s.photoWait]}>
          <ActivityIndicator color="#FFA500" />
          <Text style={s.photoWaitT}>Loading photo…</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  play: { position: 'absolute', top: '50%', left: '50%', marginLeft: -32, marginTop: -32, width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  scrub: { position: 'absolute', left: 12, right: 12, bottom: 2, height: 28, justifyContent: 'flex-end', paddingBottom: 6 },
  track: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#fff' },
  time: { position: 'absolute', bottom: 18, alignSelf: 'center', color: '#fff', fontWeight: '800', fontSize: 15, textShadowColor: '#000', textShadowRadius: 4 },
  photoWait: { backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center', gap: 8 },
  photoWaitT: { color: 'rgba(255,255,255,0.7)', fontWeight: '700', fontSize: 12 },
  hint: { color: '#fff', fontWeight: '800', fontSize: 13, marginTop: 84, textShadowColor: '#000', textShadowRadius: 4 },
  spin: { position: 'absolute', top: '50%', left: '50%', marginLeft: -12, marginTop: -12, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  sound: { position: 'absolute', right: 10, top: 60, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});
