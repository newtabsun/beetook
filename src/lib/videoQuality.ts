// Which quality a Stream (HLS) video is played in. On Android every video is played in ONE quality from start to end:
//  - the whole video then sits in the disk cache in that quality, so it plays again without internet (with automatic switching
//    the cache holds pieces of several qualities and an offline replay stops at the first missing piece);
//  - nothing changes in the middle of a short video.
// The quality follows the speed measured while earlier videos were loading, with a margin, and steps down after a stall.
// "clientBandwidthHint=N" makes Cloudflare answer with exactly one quality near N Mbit/s (checked with .github/workflows/video-check.yml).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getNetwork } from './network';

export const STEPS = [0.4, 1.1, 2, 5] as const;
/** The line must be this much faster than the video, so the buffer grows while it plays. */
export const MARGIN = 1.5;
const STREAM = /videodelivery\.net\/[^/]+\/manifest\/video\.m3u8/;
export const isStream = (uri: string) => STREAM.test(uri);
export const withStep = (uri: string, i: number) => `${uri.split('?')[0]}?clientBandwidthHint=${STEPS[Math.max(0, Math.min(STEPS.length - 1, i))]}`;
export const stepOf = (uri: string) => STEPS.findIndex((x) => uri.endsWith(`clientBandwidthHint=${x}`));

/** Highest step that a line of `mbps` can carry with the margin. */
export function stepFor(mbps: number, max: number = STEPS.length - 1): number {
  let i = 0;
  while (i < max && mbps >= STEPS[i + 1] * MARGIN) i++;
  return i;
}
/** Mixes a new measurement into the estimate: bad news counts at once, good news a little at a time. */
export const mix = (old: number | null, now: number) => (old === null ? now : now < old ? old * 0.4 + now * 0.6 : old * 0.7 + now * 0.3);

type Line = 'wifi' | 'mobile';
const KEY = 'beetook_line_speed_v1';
const est: Record<Line, number | null> = { wifi: null, mobile: null };
const line = (): Line => (getNetwork().cellular ? 'mobile' : 'wifi');
/** First videos on a line that was never measured: 480p-class on Wi-Fi, 360p-class on mobile data. */
const START: Record<Line, number> = { wifi: 2 * MARGIN, mobile: 1.1 * MARGIN };
if (Platform.OS === 'android') {
  void AsyncStorage.getItem(KEY).then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as Partial<Record<Line, number>>;
    (['wifi', 'mobile'] as const).forEach((k) => { if (est[k] === null && Number(s[k]) > 0) est[k] = Number(s[k]); });
  }).catch(() => undefined);
}
let saveT: ReturnType<typeof setTimeout> | null = null;
function save() {
  if (saveT) return;
  saveT = setTimeout(() => { saveT = null; void AsyncStorage.setItem(KEY, JSON.stringify(est)).catch(() => undefined); }, 5000);
}

/** `rate` = seconds of video that arrived per second. Very high rates come from the disk cache, not from the line. */
export function lineSample(uri: string, rate: number) {
  const i = stepOf(uri);
  if (i < 0 || !(rate > 0) || rate > 15) return;
  est[line()] = mix(est[line()], STEPS[i] * rate);
  save();
}
export const lineSpeed = () => est[line()] ?? START[line()];

/** The player ran dry: this quality is too much for the line right now. */
export function lineStalled(uri: string) {
  const i = stepOf(uri);
  if (i <= 0) return;
  est[line()] = Math.min(lineSpeed(), STEPS[i] * MARGIN * 0.95);
  save();
  chosen.clear();
}

// Preloader and player must ask for the same address, otherwise the preloaded part is downloaded a second time.
const chosen = new Map<string, string>();
/** The address to play. Android only; other platforms keep the address as it is (the browser switches quality by itself). */
export function playAddress(uri: string, saver: boolean): string {
  if (Platform.OS !== 'android' || !isStream(uri)) return uri;
  const base = uri.split('?')[0];
  if (saver) return withStep(base, 0);
  const had = chosen.get(base);
  if (had) return had;
  const pick = withStep(base, stepFor(lineSpeed(), getNetwork().cellular ? 2 : 3));
  if (chosen.size > 60) chosen.delete(chosen.keys().next().value as string);
  chosen.set(base, pick);
  return pick;
}
