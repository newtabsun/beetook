// Real "who is speaking" state for live seats: the local mic level is broadcast over a Supabase
// Realtime channel; remote speaking flags expire if no refresh arrives.
// Web: the meter opens the mic itself with echoCancellation / noiseSuppression / autoGainControl OFF.
// With those on (the browser default, used by expo-audio's recorder), phone browsers switch the page
// into voice-call mode and turn all other page audio — including the race engine — down to near
// silence. The meter only needs a level, so the call-mode processing is never needed here.
// Native: expo-audio metering; the shared audio mode keeps playback on the loudspeaker without ducking.
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { setRecordingNeeded } from '../../lib/audioMode';

const THRESHOLD_DB = -42;
const TTL_MS = 1500;
const isWeb = Platform.OS === 'web';

/** Web mic meter without call-mode processing. Returns an unsubscribe function. */
function meterWeb(onDb: (db: number) => void): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  void (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an); // analysed only, never played back
      const buf = new Float32Array(an.fftSize);
      timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        onDb(20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-9));
      }, 150);
    } catch { /* no mic or permission denied: just not "speaking" */ }
  })();
  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
  };
}

export function useSpeaking(roomId: string, me: string, micLive: boolean): Set<string> {
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });
  const rs = useAudioRecorderState(recorder, 150);
  const ch = useRef<RealtimeChannel | null>(null);
  const [remote, setRemote] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  const [webDb, setWebDb] = useState(-160);

  useEffect(() => {
    const c = supabase.channel(`live-speak-${roomId}`, { config: { broadcast: { self: false } } });
    c.on('broadcast', { event: 'speak' }, ({ payload }) => {
      const p = payload as { u: string; on: boolean };
      setRemote((m) => ({ ...m, [p.u]: p.on ? Date.now() + TTL_MS : 0 }));
    }).subscribe();
    ch.current = c;
    const t = setInterval(() => setNow(Date.now()), 400);
    return () => { clearInterval(t); ch.current = null; void supabase.removeChannel(c); };
  }, [roomId]);

  useEffect(() => {
    if (!micLive) return undefined;
    if (isWeb) {
      const off = meterWeb(setWebDb);
      return () => { off(); setWebDb(-160); };
    }
    let stopped = false;
    void (async () => {
      const p = await requestRecordingPermissionsAsync().catch(() => null);
      if (!p?.granted || stopped) return;
      await setRecordingNeeded(true);
      await recorder.prepareToRecordAsync();
      if (!stopped) recorder.record();
    })().catch(() => undefined);
    return () => {
      stopped = true;
      try { void recorder.stop(); } catch { /* not recording */ }
      void setRecordingNeeded(false);
    };
  }, [micLive, recorder]);

  const db = isWeb ? webDb : rs.isRecording ? rs.metering ?? -160 : -160;
  const mine = micLive && db > THRESHOLD_DB;
  const lastSent = useRef({ on: false, at: 0 });
  useEffect(() => {
    if (!me || !ch.current) return;
    const l = lastSent.current;
    if (mine === l.on && (!mine || now - l.at < 800)) return;
    lastSent.current = { on: mine, at: Date.now() };
    void ch.current.send({ type: 'broadcast', event: 'speak', payload: { u: me, on: mine } });
  }, [mine, me, now]);

  const out = new Set(Object.entries(remote).filter(([, exp]) => exp > now).map(([u]) => u));
  if (mine && me) out.add(me);
  return out;
}
