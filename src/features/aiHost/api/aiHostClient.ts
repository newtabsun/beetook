import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '../../../lib/supabase';
import { getDeviceId } from '../deviceId';
import type {
  AiHostImageInput,
  AiHostLanguage,
  AiHostMessage,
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

export interface SendTurnParams {
  action: 'chat' | 'voice_turn';
  language: AiHostLanguage;
  voicePersona: VoicePersona;
  hasHistory: boolean;
  history: AiHostMessage[];
  user?: AiHostUser | null;
  text?: string;
  image?: AiHostImageInput | null;
  /** True when `image` is a live capture of the user's shared screen. */
  screenFrame?: boolean;
  audio?: { base64: string; mimeType: string } | null;
  includeAudio?: boolean;
}

export const DAILY_LIMIT_MESSAGE = 'daily limit exceeded';

/** The app's own Supabase project serves the ai-host Edge Function. */
export function resolveAiHostUrl(override?: string): string {
  if (override && override.trim().length > 0) {
    return override.trim();
  }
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
  if (status === 429 || /daily.?limit|quota|rate.?limit|RESOURCE_EXHAUSTED/i.test(raw)) {
    return new Error(DAILY_LIMIT_MESSAGE);
  }
  return new Error(data?.error || `AI Host service error (HTTP ${status})`);
}

/**
 * Single client-side module talking to the Supabase Edge Function (`ai-host`).
 * Zero Gemini API keys live inside client code.
 */
export async function fetchNewUserGreeting(
  language: AiHostLanguage,
  voicePersona: VoicePersona,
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
      includeAudio: true,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw hostError(res.status, data);
  }
  return data as AiHostResponse & { skipped?: boolean };
}

export async function sendAiHostTurn(
  params: SendTurnParams,
  options: AiHostClientOptions = {}
): Promise<AiHostResponse> {
  const url = resolveAiHostUrl(options.edgeFunctionUrl);
  const res = await fetch(url, {
    method: 'POST',
    headers: await buildHeaders(options.authToken, options.deviceId),
    body: JSON.stringify({
      action: params.action,
      language: params.language,
      voicePersona: params.voicePersona,
      hasHistory: params.hasHistory,
      user: params.user ?? null,
      text: params.text ?? '',
      image: params.image
        ? { base64: params.image.base64, mimeType: params.image.mimeType }
        : null,
      screenFrame: Boolean(params.screenFrame),
      audio: params.audio ?? null,
      includeAudio: params.includeAudio !== false,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw hostError(res.status, data);
  }
  return data as AiHostResponse;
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
