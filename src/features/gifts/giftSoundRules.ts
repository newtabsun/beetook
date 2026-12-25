// When the sound of a gift may be heard. A phone whose microphone is open in a live would send the sound back to everybody
// (the room's echo canceller knows only the voices), so there it stays silent unless the person listens with a headset.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Snd } from './motions';

export const SOUND_FROM = 1000; // coins; gifts above this price have a sound
export const SOUNDS: Record<Snd, number> = {
  hero: require('../../../assets/gifts/snd_hero.mp3'), fire: require('../../../assets/gifts/snd_fire.mp3'), royal: require('../../../assets/gifts/snd_royal.mp3'), love: require('../../../assets/gifts/snd_love.mp3'),
  party: require('../../../assets/gifts/snd_party.mp3'), magic: require('../../../assets/gifts/snd_magic.mp3'), frost: require('../../../assets/gifts/snd_frost.mp3'), harp: require('../../../assets/gifts/snd_harp.mp3'),
  punch: require('../../../assets/gifts/snd_punch.mp3'), shine: require('../../../assets/gifts/snd_shine.mp3'), soar: require('../../../assets/gifts/snd_soar.mp3'), honey: require('../../../assets/gifts/snd_honey.mp3'), sail: require('../../../assets/gifts/snd_sail.mp3'),
};

/** none = no live on the screen · listen = viewer, or a guest with the microphone off · talk = this phone's microphone is on air. */
type Place = 'none' | 'listen' | 'talk';
let place: Place = 'none';
export const setGiftSoundPlace = (p: Place) => { place = p; };

const KEY = 'gift-sound-off';
let off = false;
void AsyncStorage.getItem(KEY).then((v) => { off = v === '1'; }).catch(() => undefined);
export const giftSoundOff = () => off;
export const setGiftSoundOff = (v: boolean) => { off = v; void (v ? AsyncStorage.setItem(KEY, '1') : AsyncStorage.removeItem(KEY)).catch(() => undefined); };

/** 0 = stay silent. In a live it stays under the voices. */
export function giftVolume(coins: number, headset: boolean): number {
  if (off || coins <= SOUND_FROM) return 0;
  if (place === 'talk') return headset ? 0.4 : 0;
  return place === 'listen' ? 0.55 : 0.85;
}
