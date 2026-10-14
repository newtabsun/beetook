// Engine + tyre sounds for the live car race. Two looping engine players (one per car) follow each
// car's speed as pitch/volume, plus a one-shot skid when a car is braked. Viewers can mute it.
import { useEffect, useRef } from 'react';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { engineTone } from './carRace';

const ENGINE_A = require('../../../assets/games/car-racing/engine_blue.mp3');
const ENGINE_B = require('../../../assets/games/car-racing/engine_amber.mp3');
const SKID = require('../../../assets/games/car-racing/tire_skid.mp3');

/** `level` 0..1 scales every race sound (0 = muted). */
export function useRaceAudio(sides: { 0: number; 1: number }, playing: boolean, level: number) {
  const muted = level <= 0;
  const a = useAudioPlayer(ENGINE_A);
  const b = useAudioPlayer(ENGINE_B);
  const skid = useAudioPlayer(SKID);
  const applied = useRef({ 0: -1, 1: -1 });

  useEffect(() => { void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined); }, []);

  useEffect(() => {
    for (const p of [a, b, skid]) { if (!p) continue; p.loop = true; p.shouldCorrectPitch = false; }
    return () => { for (const p of [a, b, skid]) { try { p?.pause(); } catch { /* not playing */ } } };
  }, [a, b, skid]);

  useEffect(() => {
    const pair: [typeof a, number][] = [[a, 0], [b, 1]];
    for (const [p, side] of pair) {
      if (!p) continue;
      const tone = engineTone(sides[side as 0 | 1] ?? 0);
      p.volume = muted || !playing ? 0 : tone.volume * level;
      if (!playing) { try { p.pause(); } catch { /* not playing */ } applied.current[side as 0 | 1] = -1; continue; }
      if (Math.abs(applied.current[side as 0 | 1] - tone.rate) > 0.02 && !p.playing) { try { p.play(); } catch { /* blocked */ } }
      if (Math.abs(applied.current[side as 0 | 1] - tone.rate) > 0.02) {
        applied.current[side as 0 | 1] = tone.rate;
        try { p.setPlaybackRate(tone.rate); } catch { /* unsupported */ }
      }
    }
  }, [a, b, playing, muted, level, sides]);

  return {
    skid: () => { if (muted || !skid) return; skid.loop = false; try { void skid.seekTo(0); skid.volume = 0.6 * level; skid.play(); } catch { /* ignore */ } },
    stop: () => { try { skid?.pause(); } catch { /* ignore */ } },
  };
}
