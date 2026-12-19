// Supabase Edge Function (Deno runtime)
// Single server-side Gemini integration for Bee Took AI Host ("Desu" / "ደሱ").
//
// Required Supabase Secret:
//   GEMINI_API_KEY   (set via: supabase secrets set GEMINI_API_KEY=your_key)
//
// Deploy command:
//   supabase functions deploy ai-host

import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';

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
  action: 'greet' | 'chat' | 'voice_turn' | 'tts';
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
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const apiKey = Deno.env.get('GEMINI_API_KEY') ?? '';

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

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
    '6. Creator Rewards: Profile → top-right 3-line menu (☰) → "Creators Reward" → toggle ON. Requires 10,000+ followers, 100,000+ total video views, AND L2 Partner level. Earns from views, likes, comments, and engagement on ORIGINAL videos that follow Bee Took rules.\n' +
    '7. Video Boost: Affordably Boost short videos to reach more users and promote products/services.\n' +
    '8. VIP Membership: 12,500 coins/month. Benefits: (1) Live access (0+ followers), (2) Create groups, (3) Colored text (comments, bio, anywhere), (4) Premium badge, (5) Profile ring.\n\n' +
    'Screenshot & Screen Help Rules:\n' +
    '- When an image/screenshot is attached, inspect all visible text, buttons, icons, error notices, wallet/coin figures, and Partner/VIP panels accurately without inventing unseen details.\n' +
    '- When the user describes a Bee Took UI issue, error, stuck screen, wallet/gift problem, or asks you to look at their screen, set `needs_screen_help: true` and provide a short polite `screen_help_reason`, politely asking their explicit permission first (remind them briefly not to show passwords, OTP codes, or card details).\n\n' +
    'Voice Switching Rules:\n' +
    `- Current active voice persona: "${currentPersona}". Default is ALWAYS "young_male".\n` +
    '- Only set `next_voice_persona` to a different value ("young_male", "elder_male", "young_female", or "elder_female") when the user EXPLICITLY requests that specific voice.\n' +
    '- If the user says generally "ድምፅ ቀይር" / "change voice" without choosing one, keep `next_voice_persona` equal to current voice and list the 4 options in Amharic.\n\n' +
    'Safety Refusal Rules: STRICTLY refuse illegal/fraudulent requests (fake Partner transactions, commission/coin fraud, account hacking, OTP theft, scams, bypassing bans) politely and calmly.\n\n' +
    `${langRule}${returningRule}${userStatsLine}`
  );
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

  const interaction = await audioAi.interactions.create({
    model: DEFAULT_TTS_MODEL,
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
    const hasHistory = Boolean(payload.hasHistory);
    const includeAudio = payload.includeAudio !== false;

    // 1. Proactive opening greeting ONLY for brand-new users with no conversation history
    if (action === 'greet') {
      if (hasHistory) {
        return jsonResponse({
          replyText: '',
          voicePersona: currentPersona,
          skipped: true,
        });
      }
      const greeting =
        'ሰላም ጤና ይስጥልኝ! እኔ ደሱ እባላለሁ፤ የቢ ቱክ ዲጂታል አስተናጋጅ እና የደንበኞች አገልግሎት ረዳት ነኝ። እባክዎ ምን እንድረዳዎት ይፈልጋሉ?';
      const audio = includeAudio
        ? await synthesizeWav(greeting, currentPersona, 'am')
        : {};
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

    // 3. Chat or Voice Turn (text, screenshot image, or recorded voice audio)
    const historyItems = Array.isArray(payload.history)
      ? payload.history.slice(-10)
      : [];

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

    const userText = String(payload.text || '').trim();
    if (userText) {
      userContent.push({ type: 'text', text: userText });
    } else if (payload.audio?.base64 && payload.image?.base64) {
      userContent.push({
        type: 'text',
        text: 'Listen to the user voice question and analyze the attached Bee Took screenshot carefully.',
      });
    } else if (payload.audio?.base64) {
      userContent.push({
        type: 'text',
        text: 'Transcribe the user voice message faithfully into `user_transcript` and reply naturally as Desu.',
      });
    } else if (payload.image?.base64) {
      userContent.push({
        type: 'text',
        text: 'Analyze this Bee Took screenshot or photo carefully and explain clearly what is shown and what to do next.',
      });
    } else {
      return jsonResponse({ error: 'Message text, audio, or image is required.' }, 400);
    }

    const inputSteps: Array<Record<string, unknown>> = historyItems.map((h) => ({
      type: h.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: h.text }],
    }));
    inputSteps.push({
      type: 'user_input',
      content: userContent,
    });

    const interaction = await ai.interactions.create({
      model: DEFAULT_CHAT_MODEL,
      system_instruction: buildSystemInstruction(
        language,
        hasHistory,
        payload.user,
        currentPersona
      ),
      input: inputSteps,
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
    const audio =
      includeAudio && replyText
        ? await synthesizeWav(replyText, nextPersona, language)
        : {};

    return jsonResponse({
      replyText,
      userTranscript: (parsed.user_transcript || '').trim() || undefined,
      voicePersona: nextPersona,
      needsScreenHelp: Boolean(parsed.needs_screen_help),
      screenHelpReason: (parsed.screen_help_reason || '').trim() || undefined,
      ...audio,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach AI Host service.';
    return jsonResponse({ error: message }, 500);
  }
});
