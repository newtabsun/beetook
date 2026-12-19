import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../../lib/supabase';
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

function buildHeaders(authToken?: string | null, deviceId?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${authToken || SUPABASE_ANON_KEY}`,
  };
  if (deviceId) headers['x-device-id'] = deviceId;
  return headers;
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
    headers: buildHeaders(options.authToken, options.deviceId),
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
    headers: buildHeaders(options.authToken, options.deviceId),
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
