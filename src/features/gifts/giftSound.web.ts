// Gift sounds in the browser (Web Audio): the volume also works on iPhones, and no media element fights with the voices.
import { Asset } from 'expo-asset';
import { giftVolume, SOUNDS } from './giftSoundRules';
import type { Snd } from './motions';

let ctx: AudioContext | null = null; let turn = 0;
const cache = new Map<Snd, Promise<AudioBuffer>>();
const context = () => { ctx ??= new AudioContext(); return ctx; };
// Browsers allow sound only after the first touch.
if (typeof document !== 'undefined') {
  const wake = () => { if (ctx?.state === 'suspended') void ctx.resume().catch(() => undefined); else if (!ctx) try { context(); } catch { /* no Web Audio */ } };
  document.addEventListener('pointerdown', wake, { passive: true });
}
const load = (c: AudioContext, snd: Snd) => {
  let b = cache.get(snd);
  if (!b) { b = fetch(Asset.fromModule(SOUNDS[snd]).uri).then((r) => r.arrayBuffer()).then((x) => c.decodeAudioData(x)); b.catch(() => cache.delete(snd)); cache.set(snd, b); }
  return b;
};

/** How loud a gift video may be right now. */
export const giftSoundVolume = (coins: number) => (document.hidden ? 0 : giftVolume(coins, false));

export function playGiftSound(snd: Snd, coins: number): () => void {
  const volume = giftSoundVolume(coins);
  if (!volume) return () => undefined;
  const mine = ++turn; const at = Date.now(); let src: AudioBufferSourceNode | null = null; let gain: GainNode | null = null;
  try {
    const c = context();
    void load(c, snd).then((buf) => {
      const late = (Date.now() - at) / 1000; // start where the picture already is; much too late = not at all
      if (mine !== turn || late > 0.8 || c.state !== 'running') return;
      src = c.createBufferSource(); src.buffer = buf; gain = c.createGain(); gain.gain.value = volume; src.connect(gain).connect(c.destination); src.start(0, late > 0.12 ? late : 0);
      (window as unknown as { __giftSound?: unknown[] }).__giftSound?.push({ snd, volume });
    }).catch(() => undefined);
  } catch { /* no Web Audio */ }
  return () => { if (mine === turn) turn++; try { gain?.gain.setTargetAtTime(0, context().currentTime, 0.05); src?.stop(context().currentTime + 0.3); } catch { /* ended */ } };
}
