// Gift sounds on the phone. One player, one sound at a time. It only mixes into what is playing: it takes no audio focus,
// so the voices of a live are neither paused nor turned down.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { phoneAudio } from '../../../modules/live-audio';
import { isAppActive } from '../../lib/appActive';
import { applyAudioMode } from '../../lib/audioMode';
import { giftVolume, SOUNDS } from './giftSoundRules';
import type { Snd } from './motions';

let player: AudioPlayer | null = null; let turn = 0;
const headset = () => /headset|bluetooth/.test(phoneAudio()?.outputs ?? '');

/** Returns a function that ends the sound early. */
export function playGiftSound(snd: Snd, coins: number): () => void {
  const volume = isAppActive() ? giftVolume(coins, headset()) : 0;
  if (!volume) return () => undefined;
  const mine = ++turn;
  void applyAudioMode().then(() => {
    if (mine !== turn) return;
    if (player) player.replace(SOUNDS[snd]); else player = createAudioPlayer(SOUNDS[snd]);
    player.volume = volume; player.loop = false; void player.seekTo(0).catch(() => undefined); player.play();
  }).catch(() => undefined);
  return () => { if (mine !== turn) return; turn++; try { player?.pause(); } catch { /* already gone */ } };
}
