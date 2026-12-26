import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioQuality, createAudioPlayer, IOSOutputFormat, setAudioModeAsync, useAudioRecorder, type AudioPlayer, type RecordingOptions } from 'expo-audio';
import * as Speech from 'expo-speech';
import { ensureMicPermission, type MicPermission } from '../permissions';
import { CutInGate, SpeechGate } from './speechGate';
import { holdMic } from './holdMic';

export interface RecordedVoiceClip { base64: string; mimeType: string }

/** Speech needs no more than this; ten times smaller than before, so it is sent in a moment on a weak line. */
const SPEECH: RecordingOptions = {
  isMeteringEnabled: true, extension: '.m4a', sampleRate: 16000, numberOfChannels: 1, bitRate: 32000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac', audioSource: 'voice_communication' }, // the phone takes its own loudspeaker out of the sound
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
};
const TICK = 100;
const FRESH = 6000; // while Desu speaks the recording starts again this often, so little of his own voice is in it when somebody cuts in
const TIRED = 60_000; // nobody spoke for so long: the microphone closes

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
 * talk(true): an open conversation. After every answer he listens again by himself, and people can cut in while he speaks.
 * The voice of an answer arrives in numbered pieces; they are played one after the other without waiting for the last.
 */
export function useVoiceSession(on: { heard: (clip: RecordedVoiceClip) => void; silence: () => void; cutIn: () => void; tired: () => void }) {
  const recorder = useAudioRecorder(SPEECH);
  const [isRecording, setRecording] = useState(false);
  const [isSpeaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const [isTalking, setTalking] = useState(false);
  const [isReplying, setReplying] = useState(false); // from the question until the last word of the answer
  const talking = useRef(false); const lone = useRef(0); const release = useRef<(() => void) | null>(null);
  const cb = useRef(on); cb.current = on;
  const rec = useRef<{ timer: ReturnType<typeof setInterval>; side: boolean } | null>(null); // side: only waiting for somebody to cut in
  const starting = useRef(false); const closing = useRef(false);

  // ---- speaking ----
  const player = useRef<AudioPlayer | null>(null);
  const queue = useRef<{ next: number; total: number | null; parts: Map<number, { b64: string; mime: string; text?: string }>; talking: boolean } | null>(null);
  const drop = () => { void Speech.stop().catch(() => undefined); const p = player.current; player.current = null; if (p) try { p.pause(); p.remove(); } catch { /* already released */ } };
  const stopPlayback = useCallback(() => { queue.current = null; drop(); setSpeaking(false); setReplying(false); }, []);

  const held = useRef(false); // paused for a moment to hear whether somebody is really talking
  const step = useCallback(() => {
    const q = queue.current;
    if (!q || q.talking) return;
    if (q.total !== null && q.next >= q.total) { queue.current = null; setSpeaking(false); setReplying(false); return; }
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
        if (held.current) { moved = Date.now(); return; }
        if (p.currentTime !== at) { at = p.currentTime; moved = Date.now(); } else if (Date.now() - moved > 4000) { clearInterval(watch); over(); }
      }, 500);
      p.addListener('playbackStatusUpdate', (s) => { if (s.didJustFinish) { clearInterval(watch); over(); } });
      p.play();
    } catch { over(); }
  }, []);
  const startAnswer = useCallback(() => {
    stopPlayback(); held.current = false; setReplying(true);
    queue.current = { next: 0, total: null, parts: new Map(), talking: false };
    void setAudioModeAsync({ allowsRecording: talking.current, playsInSilentMode: true }).catch(() => undefined);
  }, [stopPlayback]);
  const addVoice = useCallback((i: number, b64: string, mime: string, text?: string) => { queue.current?.parts.set(i, { b64, mime, text }); step(); }, [step]);
  const endAnswer = useCallback((total: number) => { if (queue.current) { queue.current.total = total; step(); } }, [step]);
  const playClip = useCallback((b64: string, mime: string) => { startAnswer(); addVoice(0, b64, mime); endAnswer(1); }, [addVoice, endAnswer, startAnswer]);

  // ---- listening ----
  const finish = useCallback(async (send: boolean) => {
    const r = rec.current;
    if (!r) return;
    rec.current = null; clearInterval(r.timer); setLevel(0); closing.current = true;
    try { await recorder.stop(); } catch { /* nothing was recorded */ } finally { closing.current = false; }
    if (!talking.current || send) setRecording(false); // in an open conversation the next recording follows at once: no flicker
    if (!send) return;
    try { const uri = recorder.uri; const clip = uri ? await uriToBase64(uri) : null; if (clip?.base64) { cb.current.heard(clip); return; } } catch { /* below */ }
    cb.current.silence();
  }, [recorder]);

  const open = useCallback(async (side: boolean) => {
    await recorder.prepareToRecordAsync();
    recorder.record();
    let gate = new SpeechGate(); const cut = side ? new CutInGate() : null; const t0 = Date.now(); let person = !side;
    const timer = setInterval(() => {
      const db = recorder.getStatus().metering; const t = Date.now() - t0;
      // No loudness on this phone: the button still sends, and it never records without end.
      if (typeof db !== 'number' || !Number.isFinite(db)) { if (t > (side ? FRESH : 45_000)) void finish(!side); return; }
      if (cut && !person) {
        const s = cut.feed(db, t);
        if (s === 'check' && !held.current) { held.current = true; try { player.current?.pause(); } catch { /* the piece is over */ } }
        else if (s === 'echo') { held.current = false; try { player.current?.play(); } catch { /* the piece is over */ } }
        else if (s === 'person') { person = true; held.current = false; gate = new SpeechGate(); gate.begin(t); if (rec.current) rec.current.side = false; lone.current = Date.now(); stopPlayback(); setRecording(true); cb.current.cutIn(); }
        else if (s === 'calm' && t > FRESH) void finish(false);
        return;
      }
      const s = gate.feed(db, t); setLevel(gate.level);
      if (s === 'done' || s === 'long') { lone.current = Date.now(); void finish(true); }
      else if (s === 'nothing') {
        if (!talking.current) void finish(false).then(() => cb.current.silence());
        else if (Date.now() - lone.current > TIRED) { talk(false); cb.current.tired(); }
        else void finish(false); // a fresh recording starts at once, see below
      }
    }, TICK);
    rec.current = { timer, side };
    if (!side) setRecording(true);
  }, [finish, recorder, stopPlayback]); // eslint-disable-line react-hooks/exhaustive-deps

  const listen = useCallback(async (): Promise<MicPermission> => {
    if (starting.current || (rec.current && !rec.current.side)) return 'granted';
    starting.current = true;
    try {
      if (rec.current) await finish(false);
      stopPlayback();
      const perm = await ensureMicPermission();
      if (perm !== 'granted') return perm;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await open(false);
      return 'granted';
    } catch { setRecording(false); return 'denied'; } finally { starting.current = false; }
  }, [finish, open, stopPlayback]);

  // ---- open conversation ----
  const talk = useCallback((on: boolean) => {
    if (talking.current === on) return;
    talking.current = on; lone.current = Date.now(); setTalking(on);
    if (on) void holdMic().then((r) => { if (talking.current) { release.current?.(); release.current = r; } else r(); });
    else { release.current?.(); release.current = null; held.current = false; void finish(false); setRecording(false); }
  }, [finish]);
  // Whose turn is it? Asked a few times a second: nothing can leave the conversation hanging.
  useEffect(() => {
    if (!isTalking) return undefined;
    const t = setInterval(() => {
      if (!talking.current || starting.current || closing.current) return;
      const q = queue.current; const speaks = !!q?.talking && !!player.current;
      if (rec.current) {
        if (rec.current.side && !q) void finish(false); // he is done: a new recording without his voice
        else if (!rec.current.side && q) { void finish(false); setRecording(false); } // a written question: he answers now
        return;
      }
      if (q && !speaks) return; // thinking, or between two pieces
      starting.current = true;
      void open(speaks).catch(() => { talk(false); cb.current.tired(); }).finally(() => { starting.current = false; if (!talking.current) void finish(false); });
    }, 120);
    return () => clearInterval(t);
  }, [finish, isTalking, open, talk]);

  useEffect(() => () => {
    queue.current = null; drop(); talking.current = false; release.current?.(); release.current = null;
    const r = rec.current; rec.current = null;
    if (r) { clearInterval(r.timer); try { void recorder.stop().catch(() => undefined); } catch { /* released with the screen */ } }
  }, [recorder]);

  return { isRecording, isSpeaking, isTalking, isReplying, level, listen, talk, sendNow: useCallback(() => finish(true), [finish]), cancelListening: useCallback(() => finish(false), [finish]), startAnswer, addVoice, endAnswer, playClip, stopPlayback };
}
