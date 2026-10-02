// Real "who is speaking" state for live seats: local mic level (expo-audio metering) is broadcast
// over a Supabase Realtime channel; remote speaking flags expire if no refresh arrives.
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';

const THRESHOLD_DB = -42;
const TTL_MS = 1500;

export function useSpeaking(roomId: string, me: string, micLive: boolean): Set<string> {
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });
  const rs = useAudioRecorderState(recorder, 150);
  const ch = useRef<RealtimeChannel | null>(null);
  const [remote, setRemote] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());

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
    if (!micLive) return;
    let stopped = false;
    void (async () => {
      const p = await requestRecordingPermissionsAsync().catch(() => null);
      if (!p?.granted || stopped) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => undefined);
      await recorder.prepareToRecordAsync();
      if (!stopped) recorder.record();
    })().catch(() => undefined);
    return () => { stopped = true; try { void recorder.stop(); } catch { /* not recording */ } };
  }, [micLive, recorder]);

  const mine = micLive && rs.isRecording && (rs.metering ?? -160) > THRESHOLD_DB;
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
