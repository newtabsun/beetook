// Desu ("ደሱ"), the AI host of Bee Took. Single server-side Gemini integration.
//
// Secret: GEMINI_API_KEY. Deploy with verify_jwt = false (guests may talk to Desu; the identity is checked here).
//
// Rules enforced here, never trusted to the app:
//   - Identity comes from the signed-in user (Authorization JWT) or a guest device id.
//   - Daily limits, the on/off switch and the knowledge notes come from the database (Admin → Desu AI).
//   - Conversation history is stored per user on the server.
// Two ways to answer: `stream: true` → one JSON object per line (text first, voice in pieces); otherwise one JSON
// object, exactly as apps that are already installed expect it.

import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { instructions, KNOWLEDGE_VERSION } from './knowledge.ts';
import { cost, type Meta, sameQuestion, Speaker, Splitter, wav } from './logic.ts';

type Persona = 'young_male' | 'elder_male' | 'young_female' | 'elder_female';
interface Media { base64: string; mimeType: string }
interface Payload {
  action?: 'greet' | 'chat' | 'voice_turn' | 'tts' | 'moderate';
  images?: Media[]; language?: string; voicePersona?: string; text?: string;
  user?: { displayName?: string | null; followersCount?: number; totalViews?: number; partnerLevel?: string; isVip?: boolean } | null;
  image?: Media | null; audio?: Media | null; includeAudio?: boolean; screenFrame?: boolean;
  /** Sent by newer apps. `topic`: a ready-made question from the guide, its answer may be stored for everybody. */
  stream?: boolean; platform?: 'web' | 'app'; build?: number; topic?: boolean;
}
interface Begin { stop: string | null; left: number; limit: number; voice: boolean; notes: string; notes_at: string; history: { role: string; text: string }[]; known: boolean; paid?: boolean; credits?: number }
interface Voice { b64: string; mime: string }
type Emit = (o: Record<string, unknown>) => void;

const P = 'app_9e1318caf6_';
const LIMIT_ERROR = 'daily limit exceeded';
// Whatever goes wrong with the AI service, people only see this; the reason stays in the server log.
const BUSY = 'A temporary problem. Please try again a little later.';

// First = best balance of Amharic, speed and price; the next one is used when a model is not available.
const CHAT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash-preview'];
const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
const MODERATE_MODELS = ['gemini-2.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-2.5-pro'];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const apiKey = env('GEMINI_API_KEY');
const httpOptions = { headers: { 'User-Agent': 'aistudio-build' }, ...(env('GEMINI_BASE_URL') ? { baseUrl: env('GEMINI_BASE_URL') } : {}) };
const ai = new GoogleGenAI({ apiKey, httpOptions });
const audioAi = new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions });
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const VOICES: Record<Persona, { voice: string; style: string }> = {
  young_male: { voice: 'am-et-assistant-1', style: 'Warm, charming, articulate, welcoming voice of a courteous young Ethiopian male host.' },
  elder_male: { voice: 'Charon', style: 'Deep, calm, dignified, wise tone of an elder Ethiopian man.' },
  young_female: { voice: 'Zephyr', style: 'Bright, warm, natural, expressive voice of a young woman.' },
  elder_female: { voice: 'Kore', style: 'Calm, gracious, wise, respectful tone of an elder woman.' },
};
const personaOf = (raw: unknown): Persona => { const v = String(raw ?? '').toLowerCase().trim(); return v in VOICES ? v as Persona : 'young_male'; };

const GREETING = {
  en: "Hello and welcome! I'm Desu, Bee Took's digital host. Ask me anything about Bee Took.",
  am: 'ሰላም፣ ጤና ይስጥልኝ! እኔ ደሱ ነኝ፤ የቢ ቱክ ዲጂታል አስተናጋጅ። ስለ ቢ ቱክ የፈለጉትን ይጠይቁኝ።',
};

function isQuotaError(err: unknown): boolean {
  const e = err as { status?: number | string; message?: string; error?: { message?: string; status?: string; code?: number | string } } | null | undefined;
  const text = [e?.status, e?.message, e?.error?.message, e?.error?.status, e?.error?.code].filter((v) => v !== undefined && v !== null && v !== '').join(' ');
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|limit.?exceeded|daily.?limit/i.test(text || String(err ?? ''));
}

// deno-lint-ignore no-explicit-any
type Any = any;
type Params = Record<string, unknown>;
const create = (client: GoogleGenAI, p: Params) => (client.interactions.create as (p: Params) => Promise<Any>).call(client.interactions, p);
const within = <T>(ms: number, job: Promise<T>): Promise<T> => {
  let t: ReturnType<typeof setTimeout> | undefined; const late = new Promise<T>((_, no) => { t = setTimeout(() => no(new Error('The model took too long')), ms); });
  return Promise.race([job, late]).finally(() => clearTimeout(t));
};

/** Models that just failed are asked last for a while, so nobody waits for the same failure again. */
const resting = new Map<string, number>();
const rested = (models: string[]) => { const now = Date.now(); return [...models].sort((a, b) => Number((resting.get(a) ?? 0) > now) - Number((resting.get(b) ?? 0) > now)); };
const rest = (model: string, err: unknown) => {
  const m = String((err as Error)?.message ?? err);
  resting.set(model, Date.now() + (isQuotaError(err) ? 60_000 : /404|not.?found|not supported/i.test(m) ? 600_000 : 30_000));
  console.error('model failed', model, m.slice(0, 200));
};

async function ask(client: GoogleGenAI, models: string[], params: Params, ms = 25_000): Promise<{ model: string; res: Any }> {
  let last: unknown; let quota: unknown = null;
  for (const model of rested(models)) {
    try { return { model, res: await within(ms, create(client, { ...params, model })) }; }
    catch (err) { rest(model, err); last = err; if (isQuotaError(err)) quota = err; }
  }
  throw quota ?? last;
}

/** Opens a streamed answer. Moves on to the next model only while nothing has been said yet. */
async function open(models: string[], params: Params): Promise<{ model: string; events: AsyncGenerator<Any> }> {
  let last: unknown; let quota: unknown = null;
  for (const model of rested(models)) {
    try {
      const it: AsyncIterator<Any> = (await within(8000, create(ai, { ...params, model, stream: true })))[Symbol.asyncIterator]();
      const early: Any[] = [];
      for (;;) { // wait for the first real words
        const n = await within(8000, it.next());
        if (n.done) throw new Error('Empty answer');
        if (n.value?.event_type === 'error') throw n.value;
        early.push(n.value);
        if (n.value?.event_type === 'step.delta' && n.value.delta?.type === 'text') break;
      }
      const events = async function* () {
        yield* early;
        for (;;) { const n = await within(15_000, it.next()); if (n.done) return; if (n.value?.event_type === 'error') throw n.value; yield n.value; }
      };
      return { model, events: events() };
    } catch (err) { rest(model, err); last = err; if (isQuotaError(err)) quota = err; }
  }
  throw quota ?? last;
}

const usage = { chatModel: '', in: 0, out: 0, voice: 0, usd: 0 };
type Used = typeof usage;
let compressed = true; // MP3 is ten times smaller than WAV; turned off when the service refuses it

async function speak(text: string, persona: Persona, used: Used): Promise<Voice | null> {
  const clean = text.trim();
  if (!clean) return null;
  const cfg = VOICES[persona];
  const params = (small: boolean): Params => ({
    input: [{ type: 'text', text: clean, annotations: [{ type: 'speech_metadata', style: cfg.style }] }],
    response_format: small ? { type: 'audio', mime_type: 'audio/mp3' } : { type: 'audio' },
    generation_config: { speech_config: [{ language: /[\u1200-\u137F]/.test(clean) ? 'am-ET' : 'en-US', voice: cfg.voice }] },
    store: false,
  });
  let got: { model: string; res: Any } | null = null;
  const model = TTS_MODELS[0];
  if (compressed && (resting.get(model) ?? 0) <= Date.now()) {
    try { got = { model, res: await within(20_000, create(audioAi, { ...params(true), model })) }; }
    catch (err) {
      if (/mime|format|bit_?rate|invalid.?argument|\b400\b/i.test(String((err as Error)?.message ?? err))) compressed = false; else rest(model, err);
      console.error('small voice failed', String((err as Error)?.message ?? err).slice(0, 200));
    }
  }
  got ??= await ask(audioAi, TTS_MODELS, params(false), 20_000);
  const res = got.res; const out = res.output_audio;
  const i = Number(res.usage?.total_input_tokens ?? 0); const o = Number(res.usage?.total_output_tokens ?? 0);
  used.voice += o; used.usd += cost(got.model, i, o);
  if (!out?.data) return null;
  const mime = String(out.mime_type || 'audio/wav').toLowerCase();
  if (/l16|pcm/.test(mime)) { // raw samples have to be wrapped before a phone can play them
    const raw = Uint8Array.from(atob(out.data), (c) => c.charCodeAt(0));
    const file = wav(raw, Number(/rate=(\d+)/.exec(mime)?.[1] ?? out.sample_rate ?? 24000));
    let s = ''; for (let k = 0; k < file.length; k += 0x8000) s += String.fromCharCode(...file.subarray(k, k + 0x8000));
    return { b64: btoa(s), mime: 'audio/wav' };
  }
  return { b64: out.data, mime: mime.includes('mp3') || mime.includes('mpeg') ? 'audio/mpeg' : mime.split(';')[0] };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
const stopped = (why: string) => why === 'limit' ? json({ error: LIMIT_ERROR, code: 'DAILY_LIMIT' }, 429)
  : why === 'paused' ? json({ error: 'Desu is resting. Please come back later.', code: 'PAUSED' }, 503) : json({ error: BUSY, code: 'BUSY' }, 503);

const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

/** Signed-in user id from the JWT, otherwise the guest device id sent by the app. */
async function whoIs(req: Request): Promise<{ user: string; ip: string }> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (token && token !== env('SUPABASE_ANON_KEY')) {
    try { const { data, error } = await admin.auth.getUser(token); if (!error && data.user?.id) return { user: `u:${data.user.id}`, ip: '' }; } catch { /* guest */ }
  }
  const addr = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const ip = addr ? `ip:${await hash(`desu|${addr}`)}` : '';
  const device = (req.headers.get('x-device-id') ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (device) return { user: `d:${device}`, ip };
  return { user: `a:${(await hash(`${addr || 'unknown'}|${req.headers.get('user-agent') ?? ''}`)).slice(0, 24)}`, ip };
}
const ethiopiaDay = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
async function rpc<T>(name: string, args: Params): Promise<T> {
  const { data, error } = await admin.rpc(P + name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}
const later = (job: Promise<unknown>) => {
  const safe = job.catch((e) => console.error('after answer', String(e?.message ?? e)));
  (globalThis as Any).EdgeRuntime?.waitUntil?.(safe); return safe;
};
const hidden = (s: string) => s.replace(/\S+@\S+\.\S+/g, '•').replace(/\+?\d[\d\s-]{6,}\d/g, '•');
const LEAK = /\b(gemini|supabase|google ai|livekit|cloudflare|system (prompt|instruction))/i;
const SAFE = "I can't share that, but I can help you use Bee Took.";
const b64 = (m: Media) => m.base64.replace(/^data:[^;]+;base64,/, '').trim();

/** One question → answer. Everything the app shows goes through `emit`, in both ways of answering. */
async function answer(o: { p: Payload; who: { user: string; ip: string }; day: string; web: boolean; begin: Begin; cacheKey: string; pieces: boolean; emit: Emit }) {
  const { p, who, day, begin, emit } = o;
  const started = Date.now(); const used: Used = { ...usage }; let first = 0; let ok = false; let gap = '';
  const persona = personaOf(p.voicePersona); const loud = begin.voice && p.includeAudio !== false;
  const text = String(p.text ?? '').trim().slice(0, 2000); const audio = p.audio?.base64 && p.audio.mimeType ? p.audio : null; const image = p.image?.base64 && p.image.mimeType ? p.image : null;
  const split = new Splitter(); const pieces = new Speaker(); const voices: Promise<Voice | null>[] = [];
  let meta: Meta = split.meta(); let said = ''; let heard = text;
  const say = (part: string) => {
    const i = voices.length;
    voices.push(speak(part, persona, used).then((v) => { if (v) emit({ t: 'audio', i, b64: v.b64, mime: v.mime }); return v; })
      .catch((e) => { console.error('voice failed', String(e?.message ?? e).slice(0, 200)); emit({ t: 'audio', i, b64: '' }); return null; }));
  };
  try {
    const content: Params[] = [];
    if (audio) content.push({ type: 'audio', mime_type: audio.mimeType, data: b64(audio) });
    if (image) content.push({ type: 'image', mime_type: image.mimeType, data: b64(image) });
    if (text) content.push({ type: 'text', text: p.topic ? `${text} (Answer in ${p.language === 'am' ? 'Amharic' : 'English'}.)` : text });
    if (image && p.screenFrame) content.push({ type: 'text', text: '(The picture is what the person sees on the phone right now. Look at it closely, say in a few words where they are, then say which button to tap next. A small round button with your face is you. Ignore it.)' });
    else if (image && !text && !audio) content.push({ type: 'text', text: '(Explain this Bee Took screenshot and what to do next.)' });
    if (audio && !text) content.push({ type: 'text', text: '(Voice message. Answer it. Put its exact words in "heard". If nothing understandable is said, ask politely to repeat.)' });
    const u = p.user; const personal = !p.topic && u ? [
      u.displayName ? `name "${String(u.displayName).replace(/["\n]/g, ' ').slice(0, 40)}"` : '', typeof u.followersCount === 'number' ? `${u.followersCount} followers` : '',
      typeof u.totalViews === 'number' ? `${u.totalViews} video views` : '', u.partnerLevel ? `partner level ${String(u.partnerLevel).slice(0, 8)}` : '', typeof u.isVip === 'boolean' ? (u.isVip ? 'VIP' : 'not VIP') : '',
    ].filter(Boolean).join(', ') : '';
    const { model, events } = await open(CHAT_MODELS, {
      system_instruction: instructions({
        platform: (p.platform ?? (o.web ? 'web' : 'app')) === 'web' ? 'web' : 'app', newApp: Number(p.build ?? 0) >= 2, notes: begin.notes, voice: persona, hasHistory: begin.known,
        user: `${personal ? ` The person: ${personal}. Use this only when it helps.` : ''}${who.user.startsWith('u:') ? '' : ' The person is a guest without an account.'}`,
      }),
      input: [
        ...(p.topic ? [] : begin.history).map((h) => ({ type: h.role === 'user' ? 'user_input' : 'model_output', content: [{ type: 'text', text: h.text }] })),
        { type: 'user_input', content },
      ],
      generation_config: { temperature: 0.4, thinking_level: 'minimal', max_output_tokens: 900 }, store: false,
    });
    used.chatModel = model;
    for await (const ev of events) {
      if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
        const add = split.push(ev.delta.text);
        if (LEAK.test(split.text)) { said = SAFE; break; }
        if (add) { first ||= Date.now() - started; emit({ t: 'delta', text: add }); }
        if (loud && o.pieces) pieces.next(split.text, false).forEach(say);
      } else if (ev.event_type === 'interaction.completed') {
        const g = ev.interaction?.usage ?? {}; const i = Number(g.total_input_tokens ?? 0); const c = Number(g.total_cached_tokens ?? 0); const n = Number(g.total_output_tokens ?? 0) + Number(g.total_thought_tokens ?? 0);
        used.in += i; used.out += n; used.usd += cost(model, i - c * 0.9, n);
      }
    }
    if (said) emit({ t: 'replace', text: said });
    else { const add = split.push('', true); if (add) emit({ t: 'delta', text: add }); said = split.text; meta = split.meta(); }
    if (!said) throw new Error('Empty answer');
    heard = text || meta.heard;
    if (loud) { if (o.pieces) (said === SAFE ? [SAFE] : pieces.next(said, true)).forEach(say); else say(said); }
    ok = true;
    if (meta.unknown) gap = hidden(heard);
    emit({ t: 'end', replyText: said, userTranscript: text ? undefined : meta.heard || undefined, voicePersona: meta.voice ? personaOf(meta.voice) : persona,
      needsScreenHelp: meta.screen && !image, askTeam: meta.askTeam || undefined, left: begin.left, limit: begin.limit, credits: begin.credits, voices: voices.length });
    const spoken = await Promise.all(voices);
    if (o.cacheKey && p.topic && !meta.askTeam && !meta.unknown && said !== SAFE) {
      const clips = spoken.every(Boolean) && spoken.length ? spoken as Voice[] : null;
      const small = clips && clips.reduce((n, v) => n + v.b64.length, 0) < 400_000;
      later(rpc('ai_host_cache_put', { p_key: o.cacheKey, p_question: text, p_reply: said, p_audio: small ? clips : null }));
    }
  } finally {
    await later(rpc('ai_host_finish', { p_user_key: who.user, p_ip_key: who.ip, p_day: day, p_user_text: heard || (image ? '(picture)' : ''), p_reply: said, p_gap: gap || null,
      p_turn: { ok, counted: true, paid: begin.paid ?? false, kind: audio ? 'voice' : p.screenFrame ? 'screen' : image ? 'picture' : 'text', model: used.chatModel || null, first_ms: first || null, total_ms: Date.now() - started, in: used.in, out: used.out, voice: used.voice, usd: used.usd } }));
  }
}

async function moderate(payload: Payload, userKey: string): Promise<Response> {
  // Upload safety check (silent): classifies video frames, never stored and never counted as a reply.
  // `checked: false` means the video could not be verified; the app must not publish it.
  if (!userKey.startsWith('u:')) return json({ error: 'Please sign in first', checked: false }, 401);
  const imgs = (payload.images ?? [])
    .filter((i) => i?.base64 && i?.mimeType)
    .slice(0, 5);
  if (!imgs.length) return json({ flagged: false, checked: false });
  try {
    const res = (await ask(ai, MODERATE_MODELS, {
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
    })).res;
    const out = JSON.parse(res.output_text?.trim() || '{}') as { sexual?: boolean };
    // A blocked video pauses the uploader's posting for 24 hours (admins are exempt and can lift it).
    let blockedUntil: string | null = null;
    if (out.sexual === true) {
      const { data, error } = await admin.rpc(`${P}content_strike`, { p_user: userKey.slice(2) });
      if (error) console.error('content_strike failed', error.message);
      else blockedUntil = (data as string | null) ?? null;
    }
    return json({ flagged: out.sexual === true, checked: typeof out.sexual === 'boolean', blockedUntil });
  } catch (err) {
    console.error('moderate failed', err);
    return json({ flagged: false, checked: false });
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!apiKey) return json({ error: BUSY, code: 'BUSY' }, 503);
  try {
    const p = (await req.json()) as Payload;
    const action = p.action || 'chat'; const persona = personaOf(p.voicePersona); const day = ethiopiaDay();
    const who = await whoIs(req);
    if (action === 'moderate') return await moderate(p, who.user);

    const begin = (count: boolean) => rpc<Begin>('ai_host_begin', { p_user_key: who.user, p_ip_key: who.ip, p_day: day, p_count: count });
    const web = Boolean(req.headers.get('origin'));

    // The greeting is the same for everybody: spoken once, then kept.
    if (action === 'greet') {
      const b = await begin(false);
      if (b.stop) return stopped(b.stop);
      const settings = { voice: b.voice, limit: b.limit };
      if (b.known) return json({ replyText: '', voicePersona: persona, skipped: true, ...settings });
      const text = p.language === 'en' ? GREETING.en : GREETING.am; const key = `hello|${await hash(`${text}|${persona}`)}`;
      let clip: Voice | undefined;
      if (b.voice && p.includeAudio !== false) {
        const kept = await rpc<{ audio: Voice[] | null } | null>('ai_host_cached', { p_key: key });
        clip = kept?.audio?.[0];
        if (!clip) { clip = await speak(text, persona, { ...usage }).catch(() => null) ?? undefined; if (clip) later(rpc('ai_host_cache_put', { p_key: key, p_question: 'Greeting', p_reply: text, p_audio: [clip] })); }
      }
      return json({ replyText: text, voicePersona: persona, audioBase64: clip?.b64, audioMimeType: clip?.mime, ...settings });
    }

    // Reads one of the person's own last answers aloud. Any other text is refused: this is not a free speech service.
    if (action === 'tts') {
      const text = String(p.text ?? '').trim();
      const { data } = await admin.from(`${P}ai_host_messages`).select('text').eq('user_key', who.user).eq('role', 'assistant').order('id', { ascending: false }).limit(20);
      if (!text || !(data ?? []).some((m: { text: string }) => m.text === text)) return json({ error: 'Only answers of Desu can be read aloud' }, 400);
      if (!(await begin(false)).voice || Number(await rpc('ai_host_consume', { p_user_key: `t:${who.user}`, p_day: day, p_limit: 20 })) <= 0) return stopped('busy');
      const used: Used = { ...usage }; const at = Date.now(); const clip = await speak(text, persona, used);
      later(rpc('ai_host_finish', { p_user_key: who.user, p_ip_key: '', p_day: day, p_user_text: '', p_reply: '', p_gap: null, p_turn: { ok: !!clip, kind: 'tts', total_ms: Date.now() - at, voice: used.voice, usd: used.usd } }));
      return json({ voicePersona: persona, audioBase64: clip?.b64, audioMimeType: clip?.mime });
    }

    const text = String(p.text ?? '').trim(); const media = Boolean(p.audio?.base64 || p.image?.base64);
    if (!text && !media) return json({ error: 'Message text, audio, or image is required.' }, 400);
    if ((p.audio?.base64?.length ?? 0) > 8_000_000 || (p.image?.base64?.length ?? 0) > 6_000_000) return json({ error: 'This is too large. Please send a shorter one.' }, 413);

    // Common questions are answered from the store: at once, free for the person and for us.
    let cacheKey = '';
    const q = media ? '' : sameQuestion(text);
    if (q.length >= 8) {
      const b = await begin(false);
      if (b.stop) return stopped(b.stop);
      cacheKey = await hash([KNOWLEDGE_VERSION, b.notes_at, p.platform ?? (web ? 'web' : 'app'), Number(p.build ?? 0) >= 2, persona, p.topic ? p.language ?? 'en' : /[\u1200-\u137F]/.test(text) ? 'am' : 'en', q].join('|'));
      const kept = await rpc<{ reply: string; audio: Voice[] | null } | null>('ai_host_cached', { p_key: cacheKey });
      if (kept && !(b.voice && p.includeAudio !== false && !kept.audio)) {
        const clips = b.voice && p.includeAudio !== false ? kept.audio ?? [] : [];
        later(rpc('ai_host_finish', { p_user_key: who.user, p_ip_key: '', p_day: day, p_user_text: text, p_reply: kept.reply, p_gap: null, p_turn: { ok: true, kind: 'cached' } }));
        if (p.stream) {
          const lines = [{ t: 'delta', text: kept.reply }, { t: 'end', replyText: kept.reply, voicePersona: persona, left: null, limit: b.limit, cached: true, voices: clips.length }, ...clips.map((c, i) => ({ t: 'audio', i, b64: c.b64, mime: c.mime }))];
          return new Response(lines.map((l) => JSON.stringify(l) + '\n').join(''), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/x-ndjson' } });
        }
        if (clips.length <= 1) return json({ replyText: kept.reply, voicePersona: persona, audioBase64: clips[0]?.b64, audioMimeType: clips[0]?.mime });
      }
    }

    const b = await begin(true);
    if (b.stop) return stopped(b.stop);
    const base = { p, who, day, web, begin: b, cacheKey };

    if (!p.stream) {
      const out: Record<string, unknown> = {};
      try {
        await answer({ ...base, pieces: false, emit: (e) => { if (e.t === 'end') Object.assign(out, e); if (e.t === 'audio' && e.b64) { out.audioBase64 = e.b64; out.audioMimeType = e.mime; } } });
      } catch (err) { console.error('answer failed', String((err as Error)?.message ?? err)); return stopped('busy'); }
      delete out.t; delete out.voices;
      return json(out);
    }

    const enc = new TextEncoder(); let open = true;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const emit: Emit = (e) => { if (open) try { c.enqueue(enc.encode(JSON.stringify(e) + '\n')); } catch { open = false; } };
        emit({ t: 'start' }); // the headers reach the phone at once
        void answer({ ...base, pieces: true, emit })
          .catch((err) => { console.error('answer failed', String((err as Error)?.message ?? JSON.stringify(err))); emit({ t: 'error', error: BUSY, code: 'BUSY' }); })
          .finally(() => { if (open) { open = false; try { c.close(); } catch { /* the person left */ } } });
      },
      cancel() { open = false; },
    });
    return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
  } catch (err) {
    console.error('request failed', String((err as Error)?.message ?? err));
    return stopped('busy');
  }
});
