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
  audio?: { base64: string; mimeType: string } | null;
  includeAudio?: boolean;
}

/** The app's own Supabase project serves the ai-host Edge Function. */
export function resolveAiHostUrl(override?: string): string {
  if (override && override.trim().length > 0) {
    return override.trim();
  }
  return `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/ai-host`;
}

function buildHeaders(authToken?: string | null): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${authToken || SUPABASE_ANON_KEY}`,
  };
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
    headers: buildHeaders(options.authToken),
    body: JSON.stringify({
      action: 'greet',
      language,
      voicePersona,
      hasHistory: false,
      includeAudio: true,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI Host service error (HTTP ${res.status})`);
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
    headers: buildHeaders(options.authToken),
    body: JSON.stringify({
      action: params.action,
      language: params.language,
      voicePersona: params.voicePersona,
      hasHistory: params.hasHistory,
      history: params.history.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      user: params.user ?? null,
      text: params.text ?? '',
      image: params.image
        ? { base64: params.image.base64, mimeType: params.image.mimeType }
        : null,
      audio: params.audio ?? null,
      includeAudio: params.includeAudio !== false,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI Host service error (HTTP ${res.status})`);
  }
  return data as AiHostResponse;
}
