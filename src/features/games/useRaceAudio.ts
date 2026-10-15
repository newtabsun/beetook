// Engine sound for the live car race, built only from the recording the user supplied
// (car_racing_sound.mp3, a flat-out pass). Three layers were cut from that one file offline
// (see scripts/build_race_audio.py); there is no other audio source and no music:
//   engine_cruise_loop  relaxed: pitch −4 semitones, softened top end → low speed / no pedal
//   engine_high_loop    the steady flat-out part                      → high speed
//   engine_rev_oneshot  the rev-up burst at the start of the clip     → one burst per gas tap
// Both cars use the same recording. A player's own car is the main voice and the rival sits lower;
// viewers hear both equally. Car 2 starts at a different loop position so the loops never phase-lock.
// One rAF loop eases volume and pitch with a time constant, so the note slides instead of stepping.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useAppActive } from '../../lib/appActive';

export interface CarTone { v: number; boost: boolean; brake: boolean }

/** Every tunable number for the race sound lives here. */
export const RACE_AUDIO = {
  smoothMs: 220, // easing time constant for volume and pitch
  vMin: 2, // m/s that maps to "idling" (the slowest a car can ever be)
  vMax: 34, // m/s that maps to "flat out"
  boostLoad: 0.3, // extra load while a gas ramp is building
  brakeLoad: 0.2, // load removed while a brake ramp is building
  cruiseRate: [0.88, 1.02] as [number, number], // cruise-layer playbackRate across the speed range
  highRate: [0.98, 1.12] as [number, number], // high-layer playbackRate across the speed range
  master: 0.62, // engine level at volume step 100 %
  primary: 1, // a player's own car
  secondary: 0.42, // a player's rival
  viewer: 0.72, // viewers hear both cars equally
  secondaryOffset: 1.7, // s — loop start offset for car 2 (anti phase-lock)
  revPrimary: 0.8, // rev burst level for the main car
  revSecondary: 0.26, // rev burst level for the other car
} as const;

const LAYERS = {
  cruise: require('../../../assets/music/engine_cruise_loop.mp3'),
  high: require('../../../assets/music/engine_high_loop.mp3'),
  rev: require('../../../assets/music/engine_rev_oneshot.mp3'),
};

interface Applied { load: number; vc: number; vh: number; rc: number; rh: number }
const fresh = (): Applied => ({ load: 0, vc: -1, vh: -1, rc: -1, rh: -1 });
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const loadOf = (c: CarTone) => clamp01((c.v - RACE_AUDIO.vMin) / (RACE_AUDIO.vMax - RACE_AUDIO.vMin)
  + (c.boost ? RACE_AUDIO.boostLoad : 0) - (c.brake ? RACE_AUDIO.brakeLoad : 0));
const mixOf = (side: 0 | 1, primary: 0 | 1 | null) =>
  primary === null ? RACE_AUDIO.viewer : side === primary ? RACE_AUDIO.primary : RACE_AUDIO.secondary;

export function useRaceAudio(cars: { 0: CarTone; 1: CarTone }, playing: boolean, level: number, primarySide: 0 | 1 | null) {
  const c0 = useAudioPlayer(LAYERS.cruise); const c1 = useAudioPlayer(LAYERS.cruise);
  const h0 = useAudioPlayer(LAYERS.high); const h1 = useAudioPlayer(LAYERS.high);
  const r0 = useAudioPlayer(LAYERS.rev); const r1 = useAudioPlayer(LAYERS.rev);
  const cruise = useMemo(() => [c0, c1], [c0, c1]);
  const high = useMemo(() => [h0, h1], [h0, h1]);
  const rev = useMemo(() => [r0, r1], [r0, r1]);
  const all = useMemo(() => [c0, c1, h0, h1, r0, r1], [c0, c1, h0, h1, r0, r1]);
  const live = useRef({ cars, playing, level, primarySide, applied: [fresh(), fresh()] });
  live.current.cars = cars; live.current.playing = playing;
  live.current.level = level; live.current.primarySide = primarySide;
  const active = useAppActive();
  const on = playing && level > 0 && active;

  useEffect(() => { void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined); }, []);

  useEffect(() => {
    for (const p of all) { p.shouldCorrectPitch = false; p.loop = false; }
    for (const p of [...cruise, ...high]) p.loop = true;
    return () => { for (const p of all) { try { p.pause(); } catch { /* not playing */ } } };
  }, [all, cruise, high]);

  const stop = useCallback(() => {
    live.current.applied = [fresh(), fresh()];
    for (const p of all) { try { p.pause(); } catch { /* not playing */ } }
  }, [all]);

  /** Starts both loops (silent until the frame loop raises them). Car 2 starts later in the loop. */
  const start = useCallback(() => {
    cruise.forEach((c, sd) => {
      const h = high[sd];
      try {
        if (c.playing && h.playing) return;
        c.volume = 0; h.volume = 0;
        if (sd === 1) { void c.seekTo(RACE_AUDIO.secondaryOffset); void h.seekTo(RACE_AUDIO.secondaryOffset); }
        c.play(); h.play();
      } catch { /* the browser blocks audio until the first touch */ }
    });
  }, [cruise, high]);

  // Web: autoplay is blocked until the user touches the page, so every touch retries while racing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !on) return undefined;
    const retry = () => start();
    document.addEventListener('pointerdown', retry);
    return () => document.removeEventListener('pointerdown', retry);
  }, [on, start]);

  /** One rev burst per paid gas tap. */
  const burst = useCallback((side: 0 | 1) => {
    const s = live.current;
    if (!s.playing || s.level <= 0) return;
    const p = rev[side];
    const lvl = s.primarySide === null || side === s.primarySide ? RACE_AUDIO.revPrimary : RACE_AUDIO.revSecondary;
    try { p.volume = clamp01(lvl * s.level); void p.seekTo(0); p.play(); } catch { /* ignore */ }
  }, [rev]);

  useEffect(() => {
    if (!on) { stop(); return undefined; }
    start();
    let raf = 0; let last = 0;
    const loop = (t: number) => {
      const dt = last ? Math.min((t - last) / 1000, 0.05) : 0; last = t;
      const e = 1 - Math.exp(-dt * (1000 / RACE_AUDIO.smoothMs));
      const s = live.current;
      for (const side of [0, 1] as const) {
        const a = s.applied[side];
        a.load += (loadOf(s.cars[side]) - a.load) * e;
        const gain = RACE_AUDIO.master * mixOf(side, s.primarySide) * s.level;
        // equal-power crossfade: the relaxed cruise layer hands over to the high layer
        const vc = gain * Math.cos((a.load * Math.PI) / 2);
        const vh = gain * Math.sin((a.load * Math.PI) / 2);
        const rc = lerp(RACE_AUDIO.cruiseRate[0], RACE_AUDIO.cruiseRate[1], a.load);
        const rh = lerp(RACE_AUDIO.highRate[0], RACE_AUDIO.highRate[1], a.load);
        const cp = cruise[side]; const hp = high[side];
        if (Math.abs(vc - a.vc) > 0.004) { a.vc = vc; cp.volume = clamp01(vc); }
        if (Math.abs(vh - a.vh) > 0.004) { a.vh = vh; hp.volume = clamp01(vh); }
        if (Math.abs(rc - a.rc) > 0.004) { a.rc = rc; try { cp.setPlaybackRate(rc); } catch { /* unsupported */ } }
        if (Math.abs(rh - a.rh) > 0.004) { a.rh = rh; try { hp.setPlaybackRate(rh); } catch { /* unsupported */ } }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); stop(); };
  }, [on, start, stop, cruise, high]);

  return { rev: burst, stop };
}
