// Where the time of a published camera frame goes: capture → beauty → encode → send. Measured every 2 s, written to the live
// diagnostics log every 10 s (every 2 s while the panel is open). When the encoder runs out of time the filter gives way.
import { Platform } from 'react-native';
import type { LocalVideoTrack } from 'livekit-client';
import { liveBeautyStats, lowerLiveBeauty, setLiveDiag } from '../../../modules/gpupixel-camera';
import { voiceInfo } from '../../lib/liveAudio';
import { diag, diagShown, setDiagSummary } from '../../lib/liveDiag';
import type { BeautyStats } from './beautyQuality';

interface WebFilter { stats?: BeautyStats; lower(why: string): void }
type Out = { frames: number; encS: number; sendS: number; packets: number; bytes: number };
const ms = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} ms`;

export function watchCamera(track: () => LocalVideoTrack | undefined, filter: () => WebFilter | 'native' | null): () => void {
  let last: Out | null = null; let n = 0; let pressed = 0; let busy = false; let verbose = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      if (diagShown() !== verbose) { verbose = diagShown(); setLiveDiag(verbose); }
      const rep = await track()?.getRTCStatsReport();
      if (!rep) return;
      const now: Out = { frames: 0, encS: 0, sendS: 0, packets: 0, bytes: 0 };
      let limit = 'none'; let encoder = '?'; let size = ''; let fpsIn = 0; let fpsOut = 0; let top = 0;
      rep.forEach((s: Record<string, unknown>) => {
        if (s.type === 'media-source' && s.kind !== 'audio') fpsIn = Number(s.framesPerSecond ?? 0);
        if (s.type !== 'outbound-rtp' || s.kind === 'audio') return;
        now.frames += Number(s.framesEncoded ?? 0); now.encS += Number(s.totalEncodeTime ?? 0); now.sendS += Number(s.totalPacketSendDelay ?? 0);
        now.packets += Number(s.packetsSent ?? 0); now.bytes += Number(s.bytesSent ?? 0);
        const h = Number(s.frameHeight ?? 0) * Number(s.frameWidth ?? 0);
        if (h > top) { top = h; size = `${s.frameWidth}x${s.frameHeight}`; fpsOut = Number(s.framesPerSecond ?? 0); encoder = String(s.encoderImplementation ?? '?'); }
        const l = String(s.qualityLimitationReason ?? 'none');
        if (l === 'cpu' || (l !== 'none' && limit === 'none')) limit = l;
      });
      const d = last && now.frames >= last.frames ? { f: now.frames - last.frames, e: now.encS - last.encS, s: now.sendS - last.sendS, p: now.packets - last.packets, b: now.bytes - last.bytes } : null;
      last = now;
      if (!d) return;
      const f = filter();
      let beauty = 'off'; let capture = `${fpsIn.toFixed(0)} fps`; let beautyMs = 0;
      const b = f === 'native' ? liveBeautyStats() : null;
      if (b) { beautyMs = b[2]; capture = `${b[0].toFixed(0)} fps · wait ${ms(b[1])}`; beauty = `${ms(b[2])} (max ${ms(b[3])}) · step ${b[4]} · ${b[5]}x${b[6]} · heat ${b[7]}`; }
      else if (f && f !== 'native' && f.stats) { const q = f.stats; beautyMs = q.beautyMs; capture = `${q.fps.toFixed(0)} fps · wait ${ms(q.waitMs)}`; beauty = `${ms(q.beautyMs)} (max ${ms(q.maxMs)}) · step ${q.step} · ${q.w}x${q.h} · dropped ${q.dropped}`; }
      else if (f) beauty = 'on, no timing yet';
      const enc = d.f > 0 ? (d.e / d.f) * 1000 : 0; const send = d.p > 0 ? (d.s / d.p) * 1000 : 0;
      const lines = [`Capture  ${capture}`, `Beauty  ${beauty}`, d.f === 0 ? 'Encode  paused · nobody is watching' : `Encode  ${ms(enc)} per layer · ${fpsOut.toFixed(0)} fps · ${size} · ${encoder}`,
        `Send  ${ms(send)} · ${((d.b * 8) / 2000).toFixed(0)} kbps · limit ${limit}`, `Audio  ${voiceInfo()}`];
      setDiagSummary(lines);
      if (diagShown() || n % 5 === 0) diag('time', lines.slice(0, 4).join(' | '));
      n += 1;
      // The encoder says "not enough processor time" three times in a row while the filter runs: the filter gives way.
      pressed = f && beautyMs > 0 && limit === 'cpu' ? pressed + 1 : 0;
      if (pressed >= 3) { pressed = 0; if (f === 'native') lowerLiveBeauty('encoder short of time'); else f?.lower('encoder short of time'); }
    } catch { /* statistics are optional */ } finally { busy = false; }
  };
  const t = setInterval(() => void tick(), 2000);
  return () => { clearInterval(t); if (verbose && Platform.OS !== 'web') setLiveDiag(false); };
}
