import { Platform } from 'react-native';
import { fetch as streamFetch } from 'expo/fetch';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '../../../lib/supabase';
import { getDeviceId } from '../deviceId';
import type {
  AiHostImageInput,
  AiHostLanguage,
  AiHostResponse,
  AiHostUser,
  VoicePersona,
} from '../types';

export interface AiHostClientOptions {
  edgeFunctionUrl?: string;
  authToken?: string | null;
  /** Stable per-install id used only for guests (signed-in users are identified by their JWT). */
  deviceId?: string | null;
}

/** Features this version of the app has; the server tells Desu only about what the person can really see. */
export const APP_BUILD = 2;
const PLATFORM = Platform.OS === 'web' ? 'web' : 'app';

export interface TurnParams {
  language: AiHostLanguage;
  voicePersona: VoicePersona;
  user?: AiHostUser | null;
  text?: string;
  image?: AiHostImageInput | null;
  /** True when `image` is a live capture of the user's shared screen. */
  screenFrame?: boolean;
  audio?: { base64: string; mimeType: string } | null;
  includeAudio: boolean;
  /** A ready-made question of the guide: its answer is the same for everybody and may come from the store. */
  topic?: boolean;
  /** Open conversation: the microphone stays on, so a sound may be no question at all. */
  talk?: boolean;
}
export interface TurnEnd {
  /** Only noise or people talking among themselves: no answer, and it is not counted. */
  skipped?: boolean;
  replyText: string; userTranscript?: string; voicePersona: VoicePersona; needsScreenHelp?: boolean;
  /** A short summary when a person of the team has to answer. */
  askTeam?: string; left?: number | null; limit?: number; credits?: number; voices: number;
}
export interface TurnEvents {
  onText: (all: string) => void;
  /** Empty base64: this piece has no voice; `text` is what should have been said. */
  onVoice: (index: number, base64: string, mimeType: string, text?: string) => void;
  onEnd: (end: TurnEnd) => void;
}

export const DAILY_LIMIT_MESSAGE = "You've used today's free answers.";

/** The app's own Supabase project serves the ai-host Edge Function. */
export function resolveAiHostUrl(override?: string): string {
  if (override && override.trim().length > 0) {
    return override.trim();
  }
  if (process.env.EXPO_PUBLIC_DESU_URL) return process.env.EXPO_PUBLIC_DESU_URL; // only set in the emulator check
  return `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/ai-host`;
}

/**
 * Always sends a fresh (auto-refreshed) session token plus the device id, so the server can
 * identify the user even when the token has expired or the id was still loading.
 */
async function buildHeaders(authToken?: string | null, deviceId?: string | null): Promise<Record<string, string>> {
  let token = authToken || null;
  try {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token ?? token;
  } catch {
    // keep the token we were given
  }
  const device = deviceId || (await getDeviceId());
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
    'x-device-id': device,
  };
}

/** Maps Gemini quota / rate-limit failures to the one message users are shown. */
function hostError(status: number, data: { error?: string; code?: string }): Error {
  const raw = `${data?.code ?? ''} ${data?.error ?? ''}`;
  if (status === 429 || /daily.?limit/i.test(raw)) return new Error(DAILY_LIMIT_MESSAGE);
  return new Error(status >= 400 && status < 600 && data?.error && data.error.length < 90 ? data.error : 'Desu is not reachable right now. Please try again.');
}

/**
 * Single client-side module talking to the Supabase Edge Function (`ai-host`).
 * Zero Gemini API keys live inside client code.
 */
export async function fetchNewUserGreeting(
  language: AiHostLanguage,
  voicePersona: VoicePersona,
  includeAudio: boolean,
  options: AiHostClientOptions = {}
): Promise<AiHostResponse & { skipped?: boolean }> {
  const url = resolveAiHostUrl(options.edgeFunctionUrl);
  const res = await fetch(url, {
    method: 'POST',
    headers: await buildHeaders(options.authToken, options.deviceId),
    body: JSON.stringify({
      action: 'greet',
      language,
      voicePersona,
      includeAudio,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw hostError(res.status, data);
  }
  return data as AiHostResponse & { skipped?: boolean };
}

const OFFLINE = 'No connection. Check your internet and try again.';
const LATE = 'The connection is too slow. Please try again.';

/**
 * Sends one question and hands over the answer while it is still being made: words first, then the voice in pieces.
 * Resolves when everything has arrived.
 */
export async function askDesu(params: TurnParams, on: TurnEvents, signal: AbortSignal, options: AiHostClientOptions = {}): Promise<void> {
  const headers = await buildHeaders(options.authToken, options.deviceId);
  let res;
  try {
    res = await streamFetch(resolveAiHostUrl(options.edgeFunctionUrl), {
      method: 'POST', headers, signal,
      body: JSON.stringify({
        action: params.audio ? 'voice_turn' : 'chat', stream: true, platform: PLATFORM, build: APP_BUILD,
        language: params.language, voicePersona: params.voicePersona, user: params.user ?? null, text: params.text ?? '', topic: Boolean(params.topic), talk: Boolean(params.talk),
        image: params.image ? { base64: params.image.base64, mimeType: params.image.mimeType } : null, screenFrame: Boolean(params.screenFrame),
        audio: params.audio ?? null, includeAudio: params.includeAudio,
      }),
    });
  } catch (e) { throw signal.aborted ? e : new Error(OFFLINE); }
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('ndjson')) {
    const data = (await res.json().catch(() => ({}))) as TurnEnd & { error?: string; code?: string; audioBase64?: string; audioMimeType?: string };
    if (!res.ok) throw hostError(res.status, data);
    // A server that does not stream yet: the whole answer at once.
    on.onText(data.replyText); on.onEnd({ ...data, voices: data.audioBase64 ? 1 : 0 });
    if (data.audioBase64) on.onVoice(0, data.audioBase64, data.audioMimeType || 'audio/wav');
    return;
  }
  let text = ''; let ended = false;
  const line = (raw: string) => {
    if (!raw.trim()) return;
    const e = JSON.parse(raw) as { t: string; text?: string; i?: number; b64?: string; mime?: string; error?: string; code?: string } & TurnEnd;
    if (e.t === 'delta') { text += e.text ?? ''; on.onText(text); }
    else if (e.t === 'replace') { text = e.text ?? ''; on.onText(text); }
    else if (e.t === 'audio') on.onVoice(e.i ?? 0, e.b64 ?? '', e.mime || 'audio/wav', e.text);
    else if (e.t === 'end') { ended = true; on.onEnd(e); }
    else if (e.t === 'error') throw hostError(503, e);
  };
  const reader = res.body?.getReader();
  if (!reader) { (await res.text()).split('\n').forEach(line); return; }
  // Lines are cut as bytes and decoded whole, so an Amharic letter is never split.
  const dec = new TextDecoder(); let parts: Uint8Array[] = [];
  for (;;) {
    let t: ReturnType<typeof setTimeout> | undefined;
    const quiet = new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(LATE)), 30_000); });
    const { done, value } = await Promise.race([reader.read(), quiet]).finally(() => clearTimeout(t));
    if (done) break;
    let from = 0;
    for (let i = 0; i < value.length; i++) {
      if (value[i] !== 10) continue;
      parts.push(value.subarray(from, i)); from = i + 1;
      line(dec.decode(join(parts))); parts = [];
    }
    if (from < value.length) parts.push(value.slice(from));
  }
  if (parts.length) line(dec.decode(join(parts)));
  if (!ended) throw new Error(OFFLINE);
}
function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Reads one of Desu's own last answers aloud (only when the person asks for it). */
export async function readAloud(text: string, voicePersona: VoicePersona, options: AiHostClientOptions = {}): Promise<{ base64: string; mimeType: string } | null> {
  const res = await fetch(resolveAiHostUrl(options.edgeFunctionUrl), {
    method: 'POST', headers: await buildHeaders(options.authToken, options.deviceId), body: JSON.stringify({ action: 'tts', text, voicePersona }),
  });
  const data = (await res.json().catch(() => ({}))) as { audioBase64?: string; audioMimeType?: string; error?: string };
  if (!res.ok) throw new Error('The voice is not available right now.');
  return data.audioBase64 ? { base64: data.audioBase64, mimeType: data.audioMimeType || 'audio/wav' } : null;
}

/** The background picture of Desu's page, chosen by the admin. Null = the built-in one. */
export async function fetchLook(): Promise<string | null> {
  const { data, error } = await supabase.rpc('app_9e1318caf6_ai_host_look');
  if (error) throw new Error(error.message);
  return (data as { background?: string | null } | null)?.background ?? null;
}

export interface Pack { n: number; coins: number }
export interface Offer { packs: Pack[]; daily_vip: number; vip: boolean; credits: number; coins: number }
const P = 'app_9e1318caf6_';
export async function fetchOffer(): Promise<Offer> {
  const { data, error } = await supabase.rpc(`${P}ai_host_offer`);
  if (error) throw new Error(error.message);
  return data as Offer;
}
/** The price the person saw goes along: the server takes nothing when it has changed. */
export async function buyAnswers(p: Pack): Promise<{ credits: number; coins: number }> {
  const { data, error } = await supabase.rpc(`${P}ai_host_buy`, { p_n: p.n, p_coins: p.coins });
  if (error) throw new Error(error.message);
  return data as { credits: number; coins: number };
}

export type ModerationResult = { verdict: 'clean' | 'sexual' | 'unchecked'; blockedUntil?: string | null };

/** Asks the server whether video frames contain sexual content. 'unchecked' = nobody could verify the video. */
export async function moderateFrames(frames: AiHostImageInput[]): Promise<ModerationResult> {
  if (!frames.length) return { verdict: 'unchecked' };
  try {
    const res = await fetch(resolveAiHostUrl(), {
      method: 'POST',
      headers: await buildHeaders(null, null),
      body: JSON.stringify({
        action: 'moderate',
        images: frames.map((f) => ({ base64: f.base64, mimeType: f.mimeType })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { flagged?: boolean; checked?: boolean; blockedUntil?: string | null };
    if (data.flagged === true) return { verdict: 'sexual', blockedUntil: data.blockedUntil ?? null };
    return { verdict: res.ok && data.flagged === false && data.checked !== false ? 'clean' : 'unchecked' };
  } catch {
    return { verdict: 'unchecked' };
  }
}
