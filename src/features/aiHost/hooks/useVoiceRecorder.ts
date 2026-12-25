import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioQuality, createAudioPlayer, IOSOutputFormat, setAudioModeAsync, useAudioRecorder, type AudioPlayer, type RecordingOptions } from 'expo-audio';
import * as Speech from 'expo-speech';
import { ensureMicPermission, type MicPermission } from '../permissions';
import { SpeechGate } from './speechGate';

export interface RecordedVoiceClip { base64: string; mimeType: string }

/** Speech needs no more than this; ten times smaller than before, so it is sent in a moment on a weak line. */
const SPEECH: RecordingOptions = {
  isMeteringEnabled: true, extension: '.m4a', sampleRate: 16000, numberOfChannels: 1, bitRate: 32000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
};
const TICK = 100;

async function uriToBase64(uri: string): Promise<RecordedVoiceClip> {
  const blob = await (await fetch(uri)).blob();
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader(); r.onloadend = () => ok(String(r.result || '')); r.onerror = () => no(new Error('Failed to read recorded audio.')); r.readAsDataURL(blob);
  });
  return { base64: url.slice(url.indexOf(',') + 1), mimeType: (blob.type || 'audio/mp4').split(';')[0]! };
}

async function speakOnDevice(text: string, end: () => void) {
  let started = false; let over = false;
  const done = () => { if (!over) { over = true; end(); } };
  // A phone voice that never starts or never reports its end must not leave Desu "speaking".
  setTimeout(() => { if (!started) done(); }, 4000); setTimeout(done, 5000 + text.length * 160);
  try {
    const am = /[\u1200-\u137F]/.test(text); const all = await Speech.getAvailableVoicesAsync();
    const v = all.find((x) => x.language.toLowerCase().startsWith(am ? 'am' : 'en'));
    if (!v) { done(); return; }
    Speech.speak(text, { language: v.language, voice: v.identifier, onStart: () => { started = true; }, onDone: done, onError: done, onStopped: done });
  } catch { done(); }
}

/**
 * The ears and the mouth of Desu.
 * listen(): records and stops by itself when the person has finished speaking.
 * The voice of an answer arrives in numbered pieces; they are played one after the other without waiting for the last.
 */
export function useVoiceSession(on: { heard: (clip: RecordedVoiceClip) => void; silence: () => void }) {
  const recorder = useAudioRecorder(SPEECH);
  const [isRecording, setRecording] = useState(false);
  const [isSpeaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const cb = useRef(on); cb.current = on;
  const rec = useRef<{ timer: ReturnType<typeof setInterval> } | null>(null);
  const starting = useRef(false);

  // ---- speaking ----
  const player = useRef<AudioPlayer | null>(null);
  const queue = useRef<{ next: number; total: number | null; parts: Map<number, { b64: string; mime: string; text?: string }>; talking: boolean } | null>(null);
  const drop = () => { void Speech.stop().catch(() => undefined); const p = player.current; player.current = null; if (p) try { p.pause(); p.remove(); } catch { /* already released */ } };
  const stopPlayback = useCallback(() => { queue.current = null; drop(); setSpeaking(false); }, []);

  const step = useCallback(() => {
    const q = queue.current;
    if (!q || q.talking) return;
    if (q.total !== null && q.next >= q.total) { queue.current = null; setSpeaking(false); return; }
    const part = q.parts.get(q.next);
    if (!part) return; // not here yet
    q.parts.delete(q.next); q.next++;
    if (!part.b64 && !part.text) { step(); return; }
    q.talking = true; setSpeaking(true);
    const over = () => { if (queue.current !== q || !q.talking) return; q.talking = false; drop(); step(); };
    if (!part.b64) { // the voice service did not answer: the voice of the phone reads it, when it knows the language
      void speakOnDevice(part.text!, over); return;
    }
    try {
      const p = createAudioPlayer({ uri: `data:${part.mime};base64,${part.b64}` }, { updateInterval: 200 });
      player.current = p;
      let moved = Date.now(); let at = -1;
      const watch = setInterval(() => { // a phone that cannot play this piece must not stop the rest
        if (player.current !== p) { clearInterval(watch); return; }
        if (p.currentTime !== at) { at = p.currentTime; moved = Date.now(); } else if (Date.now() - moved > 4000) { clearInterval(watch); over(); }
      }, 500);
      p.addListener('playbackStatusUpdate', (s) => { if (s.didJustFinish) { clearInterval(watch); over(); } });
      p.play();
    } catch { over(); }
  }, []);
  const startAnswer = useCallback(() => {
    stopPlayback();
    queue.current = { next: 0, total: null, parts: new Map(), talking: false };
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
  }, [stopPlayback]);
  const addVoice = useCallback((i: number, b64: string, mime: string, text?: string) => { queue.current?.parts.set(i, { b64, mime, text }); step(); }, [step]);
  const endAnswer = useCallback((total: number) => { if (queue.current) { queue.current.total = total; step(); } }, [step]);
  const playClip = useCallback((b64: string, mime: string) => { startAnswer(); addVoice(0, b64, mime); endAnswer(1); }, [addVoice, endAnswer, startAnswer]);

  // ---- listening ----
  const finish = useCallback(async (send: boolean) => {
    const r = rec.current;
    if (!r) return;
    rec.current = null; clearInterval(r.timer); setLevel(0);
    try { await recorder.stop(); } catch { /* nothing was recorded */ }
    setRecording(false);
    if (!send) return;
    try { const uri = recorder.uri; const clip = uri ? await uriToBase64(uri) : null; if (clip?.base64) { cb.current.heard(clip); return; } } catch { /* below */ }
    cb.current.silence();
  }, [recorder]);

  const listen = useCallback(async (): Promise<MicPermission> => {
    if (rec.current || starting.current) return 'granted';
    starting.current = true;
    try {
      stopPlayback();
      const perm = await ensureMicPermission();
      if (perm !== 'granted') return perm;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      const gate = new SpeechGate(); const t0 = Date.now();
      const timer = setInterval(() => {
        const db = recorder.getStatus().metering; const t = Date.now() - t0;
        // No loudness on this phone: the button still sends, and it never records without end.
        if (typeof db !== 'number' || !Number.isFinite(db)) { if (t > 45_000) void finish(true); return; }
        const s = gate.feed(db, t); setLevel(gate.level);
        if (s === 'done' || s === 'long') void finish(true);
        else if (s === 'nothing') void finish(false).then(() => cb.current.silence());
      }, TICK);
      rec.current = { timer };
      setRecording(true);
      return 'granted';
    } catch { setRecording(false); return 'denied'; } finally { starting.current = false; }
  }, [finish, recorder, stopPlayback]);

  useEffect(() => () => {
    queue.current = null; drop();
    const r = rec.current; rec.current = null;
    if (r) { clearInterval(r.timer); try { void recorder.stop().catch(() => undefined); } catch { /* released with the screen */ } }
  }, [recorder]);

  return { isRecording, isSpeaking, level, listen, sendNow: useCallback(() => finish(true), [finish]), cancelListening: useCallback(() => finish(false), [finish]), startAnswer, addVoice, endAnswer, playClip, stopPlayback };
}
