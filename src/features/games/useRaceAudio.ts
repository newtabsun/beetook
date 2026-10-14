// Engine sound for the live car race: one seamless loop per car, whose pitch and volume follow that
// car's own speed plus the gas/brake ramp that is still building. The two loops are different engine
// recordings and are tuned a little apart, so the cars are always distinguishable by ear.
// `level` 0..1 scales everything (0 = silent).
import { useEffect, useRef } from 'react';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { engineTone } from './carRace';

export interface CarTone { v: number; boost: boolean; brake: boolean }

const ENGINE = [
  require('../../../assets/games/car-racing/engine_car_a.mp3'),
  require('../../../assets/games/car-racing/engine_car_b.mp3'),
];
/** Pitch bias per car: car 1 sits slightly higher than car 0 on top of the different sample. */
const BIAS = [0.95, 1.07] as const;
const SIDES = [0, 1] as const;

export function useRaceAudio(cars: { 0: CarTone; 1: CarTone }, playing: boolean, level: number) {
  const muted = level <= 0;
  const a = useAudioPlayer(ENGINE[0]);
  const b = useAudioPlayer(ENGINE[1]);
  const applied = useRef([{ rate: -1, volume: -1 }, { rate: -1, volume: -1 }]);
  const players = [a, b];

  useEffect(() => { void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined); }, []);

  useEffect(() => {
    for (const p of players) { if (!p) continue; p.loop = true; p.shouldCorrectPitch = false; }
    return () => { for (const p of players) { try { p?.pause(); } catch { /* not playing */ } } };
  }, [a, b]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    for (const side of SIDES) {
      const p = players[side];
      if (!p) continue;
      const car = cars[side] ?? { v: 0, boost: false, brake: false };
      const tone = engineTone(car.v, car.boost, car.brake, BIAS[side]);
      const target = muted || !playing ? 0 : Math.min(1, tone.volume * level);
      const last = applied.current[side];
      if (target <= 0) {
        if (last.volume !== 0) { try { p.pause(); } catch { /* not playing */ } last.volume = 0; last.rate = -1; }
        continue;
      }
      if (last.volume === 0) { try { p.play(); } catch { /* blocked by the platform */ } }
      if (Math.abs(tone.rate - last.rate) > 0.01) { last.rate = tone.rate; try { p.setPlaybackRate(tone.rate); } catch { /* unsupported */ } }
      if (Math.abs(target - last.volume) > 0.02) { last.volume = target; p.volume = target; }
    }
  }, [a, b, cars, playing, muted, level]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    stop: () => {
      for (const p of players) { try { p?.pause(); } catch { /* ignore */ } }
      applied.current = [{ rate: -1, volume: -1 }, { rate: -1, volume: -1 }];
    },
  };
}
