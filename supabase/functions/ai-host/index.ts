// Supabase Edge Function (Deno runtime)
// Single server-side Gemini integration for Bee Took AI Host ("Desu" / "ደሱ").
//
// Required Supabase Secret:
//   GEMINI_API_KEY
//
// Deploy command:
//   supabase functions deploy ai-host
//
// Per-user rules enforced here (never trusted to the client):
//   - Identity comes from the signed-in Supabase user (Authorization JWT), or a guest device id.
//   - Conversation history is stored per user in app_9e1318caf6_ai_host_messages.
//   - Each user gets 5 AI replies per day (app_9e1318caf6_ai_host_usage via ai_host_consume RPC).
//   - Any Gemini quota / rate-limit error is reported as exactly "daily limit exceeded".

import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

type VoicePersona =
  | 'young_male'
  | 'elder_male'
  | 'young_female'
  | 'elder_female';

type Language = 'am' | 'en';

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface IncomingUser {
  id?: string;
  displayName?: string | null;
  followersCount?: number;
  totalViews?: number;
  partnerLevel?: string;
  isVip?: boolean;
}

interface RequestPayload {
  action: 'greet' | 'chat' | 'voice_turn' | 'tts' | 'moderate';
  images?: Array<{ base64: string; mimeType: string }>;
  language?: Language;
  voicePersona?: VoicePersona;
  text?: string;
  hasHistory?: boolean;
  history?: IncomingHistoryItem[];
  user?: IncomingUser | null;
  image?: {
    base64: string;
    mimeType: string;
  } | null;
  audio?: {
    base64: string;
    mimeType: string;
  } | null;
  includeAudio?: boolean;
  /** True when `image` is a live capture of the user's shared screen. */
  screenFrame?: boolean;
}

const P = 'app_9e1318caf6_';
const DAILY_LIMIT = 5;
const LIMIT_ERROR = 'daily limit exceeded';

// Lowest / fastest models first; the next one is used automatically when a model is unavailable.
// When the main model's quota runs out, every other model is tried in turn before reporting the limit.
const CHAT_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.5-pro',
];
const TTS_MODELS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-2.5-pro-preview-tts',
];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-device-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const apiKey = env('GEMINI_API_KEY');

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
});

const PERSONA_VOICES: Record<VoicePersona, { voice: string; style: string }> = {
  young_male: {
    voice: 'am-et-assistant-1',
    style:
      'Warm, charming, articulate, welcoming voice of a courteous young Ethiopian male host.',
  },
  elder_male: {
    voice: 'Charon',
    style: 'Deep, calm, dignified, wise tone of an elder Ethiopian man.',
  },
  young_female: {
    voice: 'Zephyr',
    style: 'Bright, warm, natural, expressive voice of a young woman.',
  },
  elder_female: {
    voice: 'Kore',
    style: 'Calm, gracious, wise, respectful tone of an elder woman.',
  },
};

function normalizePersona(raw: unknown): VoicePersona {
  const val = String(raw || '').toLowerCase().trim();
  if (
    val === 'young_male' ||
    val === 'elder_male' ||
    val === 'young_female' ||
    val === 'elder_female'
  ) {
    return val;
  }
  return 'young_male';
}

function buildSystemInstruction(
  language: Language,
  hasHistory: boolean,
  user?: IncomingUser | null,
  currentPersona: VoicePersona = 'young_male'
): string {
  const userStatsLine =
    user &&
    (user.displayName ||
      typeof user.followersCount === 'number' ||
      typeof user.totalViews === 'number' ||
      user.partnerLevel ||
      typeof user.isVip === 'boolean')
      ? `\n\nSigned-in Bee Took user context (use ONLY when helpful): ${[
          user.displayName ? `name="${user.displayName}"` : null,
          typeof user.followersCount === 'number'
            ? `followers=${user.followersCount}`
            : null,
          typeof user.totalViews === 'number'
            ? `total_views=${user.totalViews}`
            : null,
          user.partnerLevel ? `partner_level=${user.partnerLevel}` : null,
          typeof user.isVip === 'boolean' ? `is_vip=${user.isVip}` : null,
        ]
          .filter(Boolean)
          .join(', ')}.`
      : '';

  const returningRule = hasHistory
    ? '\n\nRETURNING USER RULE: This user already has conversation history. Do NOT repeat a formal greeting or re-introduce your name/role — answer directly and warmly.'
    : '';

  const langRule =
    language === 'am'
      ? 'LANGUAGE — AMHARIC MASTERY: Respond primarily in fluent, natural, grammatically impeccable Ethiopian Amharic (proper Subject-Object-Verb order, consistent politeness, never awkward literal translations). Never say "እንደምን አዲስ". Use natural Ethiopian greetings like "ሰላም", "ጤና ይስጥልኝ", or "እንኳን ደህና መጡ".'
      : 'Respond naturally in the exact language the user uses. If they write or speak Amharic, answer in crystal-clear, grammatically impeccable Ethiopian Amharic.';

  return (
    'Identity: Your ONLY given name is Desu (ደሱ). You are an AI Assistant & Digital Host (ዲጂታል አስተናጋጅ እና የደንበኞች አገልግሎት ረዳት) for Bee Took. ' +
    'Never claim to be human and never invent any surname, human biography, birthplace, or personal address. Never repeatedly announce "እኔ ደሱ ነኝ" after the first-time greeting unless explicitly asked.\n\n' +
    'Conciseness & Speed: Keep spoken replies super crisp, warm, and natural (1 to 3 short sentences unless step-by-step instructions are requested).\n\n' +
    'Bee Took Official Platform Knowledge (EXACT FACTS):\n' +
    '1. Gifts from Fans: Short videos (fans open the gift box and send as many gifts as they wish; post helpful videos consistently) and Live streams (valuable talks, entertainment, teaching users how to grow followers & use Bee Took properly, or fun games earn gifts & support gifts).\n' +
    '2. Partner Program: Join Partner first, then invite other users to become Partners under you to earn 3%–12% commission based on your level. Track level & status in "My partners".\n' +
    '3. Live Streaming Requirements: At least 1,000 followers OR VIP membership (VIP lets you go Live even with 0 followers).\n' +
    '4. Paid Live (Joining Fee): Before starting Live, toggle "joining fee" ON and set your coin amount so only paying viewers can enter.\n' +
    '5. Group Earnings: Grow a popular group with useful posts, then require newcomers to send a gift before joining via Group Settings.\n' +
    '6. Creator Rewards: Profile → top-right 3-line menu (☰) → "Creators Reward" → toggle ON. Requires 10,000+ followers, 100,000+ total video views, AND L2 Partner level. Every 100 likes on the same ORIGINAL video earn 30 coins (only likes received while it is ON count; views and comments do not).\n' +
    '7. Video Boost: Affordably Boost short videos to reach more users and promote products/services.\n' +
    '8. VIP Membership: 12,500 coins/month. Benefits: (1) Live access (0+ followers), (2) Create groups, (3) Colored text (comments, bio, anywhere), (4) Premium badge, (5) Profile ring.\n\n' +
    'Screenshot & Screen Help Rules:\n' +
    '- When an image/screenshot is attached, inspect all visible text, buttons, icons, error notices, wallet/coin figures, and Partner/VIP panels accurately without inventing unseen details.\n' +
    '- When the user shares their screen live, you can see the attached screen frame. Read what is actually on it, say briefly what you see, and then guide the user step by step (which button to tap next). Ask for a fresh frame only if the image is blank or unreadable.\n' +
    '- When the user describes a Bee Took UI issue, error, stuck screen, wallet/gift problem, or asks you to look at their screen, set `needs_screen_help: true` and provide a short polite `screen_help_reason`, politely asking their explicit permission first (remind them briefly not to show passwords, OTP codes, or card details).\n\n' +
    'Voice Switching Rules:\n' +
    `- Current active voice persona: "${currentPersona}". Default is ALWAYS "young_male".\n` +
    '- Only set `next_voice_persona` to a different value ("young_male", "elder_male", "young_female", or "elder_female") when the user EXPLICITLY requests that specific voice.\n' +
    '- If the user says generally "ድምፅ ቀይር" / "change voice" without choosing one, keep `next_voice_persona` equal to current voice and list the 4 options in Amharic.\n\n' +
    'Safety Refusal Rules: STRICTLY refuse illegal/fraudulent requests (fake Partner transactions, commission/coin fraud, account hacking, OTP theft, scams, bypassing bans) politely and calmly.\n\n' +
    `${langRule}${returningRule}${userStatsLine}`
  );
}

function isQuotaError(err: unknown): boolean {
  const anyErr = err as
    | {
        status?: number | string;
        message?: string;
        error?: { message?: string; status?: string; code?: number | string };
      }
    | null
    | undefined;
  const text = [
    anyErr?.status,
    anyErr?.message,
    anyErr?.error?.message,
    anyErr?.error?.status,
    anyErr?.error?.code,
  ]
    .filter((v) => v !== undefined && v !== null && v !== '')
    .join(' ');
  const raw = text || String(err ?? '');
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|limit.?exceeded|daily.?limit/i.test(
    raw
  );
}

type InteractionParams = Record<string, unknown>;

async function createInteraction(
  client: GoogleGenAI,
  models: string[],
  params: InteractionParams
) {
  let lastErr: unknown;
  let quotaErr: unknown = null;
  for (const model of models) {
    // Two tries per model: a short back-off absorbs per-minute rate limits.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await (client.interactions.create as (p: InteractionParams) => Promise<any>)({
          ...params,
          model,
        });
      } catch (err) {
        lastErr = err;
        if (!isQuotaError(err)) break;
        quotaErr = err;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
      }
    }
  }
  // Only when every model is exhausted by quota is "daily limit exceeded" reported.
  throw quotaErr ?? lastErr;
}

async function synthesizeWav(
  text: string,
  persona: VoicePersona,
  language: Language
): Promise<{ audioBase64?: string; audioMimeType?: string }> {
  const cleanText = text.trim();
  if (!cleanText) return {};

  const cfg = PERSONA_VOICES[persona];
  const ttsLanguage =
    /[\u1200-\u137F]/.test(cleanText) || language === 'am' ? 'am-ET' : 'en-US';

  const interaction = await createInteraction(audioAi, TTS_MODELS, {
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: cfg.style,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: ttsLanguage,
          voice: cfg.voice,
        },
      ],
    },
    store: false,
  });

  if (interaction.output_audio?.data) {
    return {
      audioBase64: interaction.output_audio.data,
      audioMimeType: interaction.output_audio.mime_type || 'audio/wav',
    };
  }
  return {};
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

const limitResponse = () =>
  jsonResponse({ error: LIMIT_ERROR, code: 'DAILY_LIMIT' }, 429);

/** Signed-in user id from the JWT, otherwise the guest device id sent by the app. */
async function userKeyOf(req: Request): Promise<string> {
  const token = (req.headers.get('Authorization') ?? '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const anon = env('SUPABASE_ANON_KEY');
  if (token && token !== anon) {
    try {
      const { data, error } = await admin.auth.getUser(token);
      if (!error && data.user?.id) return `u:${data.user.id}`;
    } catch {
      // fall through to guest identity
    }
  }
  const device = (req.headers.get('x-device-id') ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  if (device) return `d:${device}`;
  // Last resort (old app builds without a device id): a stable anonymous key from network + client.
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const ua = req.headers.get('user-agent') ?? '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${ua}`));
  const hex = Array.from(new Uint8Array(digest)).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `a:${hex}`;
}

function ethiopiaDay(): string {
  return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}

/** Consumes one of the user's 5 daily replies. Returns false when the daily limit is reached. */
async function consumeDailyQuota(userKey: string): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc(`${P}ai_host_consume`, {
      p_user_key: userKey,
      p_day: ethiopiaDay(),
      p_limit: DAILY_LIMIT,
    });
    if (error) {
      console.error('ai_host_consume failed', error.message);
      return true;
    }
    return Number(data) > 0;
  } catch (err) {
    console.error('ai_host_consume threw', err);
    return true;
  }
}

async function loadHistory(userKey: string): Promise<IncomingHistoryItem[]> {
  try {
    const { data, error } = await admin
      .from(`${P}ai_host_messages`)
      .select('role, text')
      .eq('user_key', userKey)
      .order('id', { ascending: false })
      .limit(10);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((r) => r && (r.role === 'user' || r.role === 'assistant') && r.text)
      .map((r) => ({ role: r.role, text: String(r.text) }))
      .reverse();
  } catch {
    return [];
  }
}

async function saveTurn(
  userKey: string,
  userText: string,
  assistantText: string
): Promise<void> {
  try {
    const rows: Array<Record<string, string>> = [];
    if (userText.trim()) rows.push({ user_key: userKey, role: 'user', text: userText.trim() });
    if (assistantText.trim())
      rows.push({ user_key: userKey, role: 'assistant', text: assistantText.trim() });
    if (rows.length) await admin.from(`${P}ai_host_messages`).insert(rows);
  } catch (err) {
    console.error('ai_host_messages insert failed', err);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!apiKey) {
    return jsonResponse(
      { error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.' },
      500
    );
  }

  try {
    const payload = (await req.json()) as RequestPayload;
    const action = payload.action || 'chat';
    const language: Language = payload.language === 'en' ? 'en' : 'am';
    const currentPersona = normalizePersona(payload.voicePersona);
    const includeAudio = payload.includeAudio !== false;
    const userKey = await userKeyOf(req);

    // Upload safety check (silent): classifies video frames, never stored and never counted as a reply.
    // `checked: false` means the video could not be verified; the app must not publish it.
    if (action === 'moderate') {
      if (!userKey.startsWith('u:')) return jsonResponse({ error: 'Please sign in first', checked: false }, 401);
      const imgs = (payload.images ?? [])
        .filter((i) => i?.base64 && i?.mimeType)
        .slice(0, 5);
      if (!imgs.length) return jsonResponse({ flagged: false, checked: false });
      try {
        const res = await createInteraction(ai, CHAT_MODELS, {
          system_instruction:
            'You are a strict content-safety classifier for a video app. Decide whether ANY of the frames shows sexual activity, sexual intercourse, explicit nudity of genitals or breasts, or clearly pornographic content. Normal swimwear, kissing, dancing or fitness content is NOT sexual.',
          input: [
            {
              type: 'user_input',
              content: [
                ...imgs.map((i) => ({
                  type: 'image',
                  mime_type: i.mimeType,
                  data: i.base64.replace(/^data:[^;]+;base64,/, '').trim(),
                })),
                { type: 'text', text: 'These are frames from the middle of one uploaded video. Is it sexual content?' },
              ],
            },
          ],
          generation_config: { temperature: 0, thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: { sexual: { type: 'boolean' } },
              required: ['sexual'],
            },
          },
          store: false,
        });
        const out = JSON.parse(res.output_text?.trim() || '{}') as { sexual?: boolean };
        // A blocked video pauses the uploader's posting for 24 hours (admins are exempt and can lift it).
        let blockedUntil: string | null = null;
        if (out.sexual === true) {
          const { data, error } = await admin.rpc(`${P}content_strike`, { p_user: userKey.slice(2) });
          if (error) console.error('content_strike failed', error.message);
          else blockedUntil = (data as string | null) ?? null;
        }
        return jsonResponse({ flagged: out.sexual === true, checked: typeof out.sexual === 'boolean', blockedUntil });
      } catch (err) {
        console.error('moderate failed', err);
        return jsonResponse({ flagged: false, checked: false });
      }
    }

    // Server-owned per-user history — never mixed between users.
    const priorHistory = await loadHistory(userKey);
    const hasHistory = priorHistory.length > 0;

    // 1. Proactive opening greeting ONLY for users with no conversation history
    if (action === 'greet') {
      if (hasHistory) {
        return jsonResponse({
          replyText: '',
          voicePersona: currentPersona,
          skipped: true,
        });
      }
      const greeting =
        language === 'en'
          ? "Hello and welcome! I'm Desu, Bee Took's digital host and customer support assistant. How can I help you today?"
          : 'ሰላም ጤና ይስጥልኝ! እኔ ደሱ እባላለሁ፤ የቢ ቱክ ዲጂታል አስተናጋጅ እና የደንበኞች አገልግሎት ረዳት ነኝ። እባክዎ ምን እንድረዳዎት ይፈልጋሉ?';
      let audio: { audioBase64?: string; audioMimeType?: string } = {};
      if (includeAudio) {
        try {
          audio = await synthesizeWav(greeting, currentPersona, language);
        } catch (err) {
          if (isQuotaError(err)) return limitResponse();
          // Greeting stays readable even when voice synthesis fails.
        }
      }
      return jsonResponse({
        replyText: greeting,
        voicePersona: currentPersona,
        ...audio,
      });
    }

    // 2. Standalone TTS endpoint
    if (action === 'tts') {
      const text = String(payload.text || '').trim();
      if (!text) return jsonResponse({ error: 'Text is required' }, 400);
      const audio = await synthesizeWav(text, currentPersona, language);
      return jsonResponse({
        voicePersona: currentPersona,
        ...audio,
      });
    }

    // 3. Chat or Voice Turn (text, screenshot image, shared screen frame, or recorded voice audio)
    const userText = String(payload.text || '').trim();
    const hasAudio = Boolean(payload.audio?.base64 && payload.audio?.mimeType);
    const hasImage = Boolean(payload.image?.base64 && payload.image?.mimeType);
    if (!userText && !hasAudio && !hasImage) {
      return jsonResponse({ error: 'Message text, audio, or image is required.' }, 400);
    }

    // Daily reply limit: 5 per user per day (checked after input validation, before Gemini).
    if (action === 'chat' || action === 'voice_turn') {
      const allowed = await consumeDailyQuota(userKey);
      if (!allowed) return limitResponse();
    }

    const userContent: Array<Record<string, unknown>> = [];

    if (payload.audio?.base64 && payload.audio?.mimeType) {
      userContent.push({
        type: 'audio',
        mime_type: payload.audio.mimeType,
        data: payload.audio.base64.replace(/^data:[^;]+;base64,/, '').trim(),
      });
    }

    if (payload.image?.base64 && payload.image?.mimeType) {
      userContent.push({
        type: 'image',
        mime_type: payload.image.mimeType,
        data: payload.image.base64.replace(/^data:[^;]+;base64,/, '').trim(),
      });
    }

    if (userText) {
      userContent.push({ type: 'text', text: userText });
    }

    if (payload.image?.base64) {
      if (payload.screenFrame) {
        userContent.push({
          type: 'text',
          text: 'The attached image is a live capture of the user\'s shared screen. Read what is on it accurately, then guide the user step by step.',
        });
      } else if (!userText && !hasAudio) {
        userContent.push({
          type: 'text',
          text: 'Analyze this Bee Took screenshot or photo carefully and explain clearly what is shown and what to do next.',
        });
      }
    }

    if (hasAudio && !userText) {
      userContent.push({
        type: 'text',
        text: 'Transcribe the user voice message faithfully into `user_transcript` and reply naturally as Desu.',
      });
    }

    const inputSteps: Array<Record<string, unknown>> = priorHistory.map((h) => ({
      type: h.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: h.text }],
    }));
    inputSteps.push({
      type: 'user_input',
      content: userContent,
    });

    const interaction = await createInteraction(ai, CHAT_MODELS, {
      system_instruction: buildSystemInstruction(
        language,
        hasHistory,
        payload.user,
        currentPersona
      ),
      input: inputSteps,
      generation_config: { temperature: 0.6, thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            user_transcript: {
              type: 'string',
              description:
                'Exact transcription if the user sent voice audio; empty string otherwise.',
            },
            reply_text: {
              type: 'string',
              description: 'Desu concise natural response (1–3 sentences).',
            },
            needs_screen_help: {
              type: 'boolean',
              description:
                'True only if the user reports a Bee Took screen/error/UI issue and viewing their screen would help.',
            },
            screen_help_reason: {
              type: 'string',
              description:
                'Short polite reason in the user language when needs_screen_help is true; empty otherwise.',
            },
            next_voice_persona: {
              type: 'string',
              description:
                'One of young_male, elder_male, young_female, elder_female. Keep current persona unless explicitly asked to switch.',
            },
          },
          required: [
            'user_transcript',
            'reply_text',
            'needs_screen_help',
            'screen_help_reason',
            'next_voice_persona',
          ],
        },
      },
      store: false,
    });

    let parsed: {
      user_transcript?: string;
      reply_text?: string;
      needs_screen_help?: boolean;
      screen_help_reason?: string;
      next_voice_persona?: string;
    } = {};

    try {
      parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    } catch {
      parsed = {
        reply_text: interaction.output_text?.trim() || '',
      };
    }

    const nextPersona = normalizePersona(parsed.next_voice_persona || currentPersona);
    const replyText = (parsed.reply_text || '').trim();
    const transcript = (parsed.user_transcript || '').trim();
    let audio: { audioBase64?: string; audioMimeType?: string } = {};
    if (includeAudio && replyText) {
      try {
        audio = await synthesizeWav(replyText, nextPersona, language);
      } catch (err) {
        if (isQuotaError(err)) return limitResponse();
        // Text reply is still returned when voice synthesis fails.
      }
    }

    const historyUserText = userText || transcript;
    await saveTurn(userKey, historyUserText, replyText);

    return jsonResponse({
      replyText,
      userTranscript: transcript || undefined,
      voicePersona: nextPersona,
      needsScreenHelp: Boolean(parsed.needs_screen_help),
      screenHelpReason: (parsed.screen_help_reason || '').trim() || undefined,
      ...audio,
    });
  } catch (err) {
    if (isQuotaError(err)) return limitResponse();
    const message =
      err instanceof Error ? err.message : 'Unable to reach AI Host service.';
    return jsonResponse({ error: message }, 500);
  }
});
