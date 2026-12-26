import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { askDesu, buyAnswers, DAILY_LIMIT_MESSAGE, fetchNewUserGreeting, fetchOffer, readAloud, type Offer, type Pack } from './api/aiHostClient';
import { setDesuMode } from './desuStore';
import { openWallet } from '../../lib/walletNav';
import { formatCoins } from '../../lib/wallet';
import { friendlyError } from '../../lib/errors';
import { useVoiceSession } from './hooks/useVoiceRecorder';
import { ensureMicPermission } from './permissions';
import { canShareScreen, createScreenShareSession } from './screenShare';
import { historyOwner, loadConversations, saveConversation, titleOf, type AiHostConversation } from './history';
import type { AiHostImageInput, AiHostLanguage, AiHostMessage, AiHostUser, VoicePersona } from './types';
import { fetchMyProfile } from '../../lib/api';
import { partnerOverview } from '../../lib/partner';
import { useMyVip } from '../../components/Vip';
import { showConfirm } from '../../components/DialogHost';
import { sendSupport } from '../../lib/menu';
import { isGuest, requireSignIn } from '../../lib/guest';
import { isAppActive, onAppActiveChange } from '../../lib/appActive';

const KEY = { consent: 'beetook.aiHost.screenConsent', voice: 'beetook.aiHost.voice', lang: 'beetook.aiHost.lang' };
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const say = (e: unknown) => (e instanceof Error ? e.message : 'Unable to reach Desu right now.');

type Ask = { text?: string; image?: AiHostImageInput | null; audio?: { base64: string; mimeType: string }; topic?: boolean };

/** Everything Desu does, independent of how he is shown (full page or small button). */
export function useDesu() {
  const vip = useMyVip();
  const [me, setMe] = useState<Omit<AiHostUser, 'isVip'> | null>(null);
  const user = useMemo<AiHostUser | null>(() => (me ? { ...me, isVip: vip } : null), [me, vip]);
  const [persona, setPersona] = useState<VoicePersona>('young_male');
  const [messages, setMessages] = useState<AiHostMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [canRead, setCanRead] = useState(false); // a written answer without voice: offer to read it
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [credits, setCredits] = useState(0);
  const [offer, setOffer] = useState<Offer | 'guest' | null>(null);
  const [buying, setBuying] = useState(false);
  const blocked = useRef<Ask | null>(null); // the question that met the limit: asked again by itself after buying
  const [team, setTeam] = useState<{ text: string; state: 'ask' | 'sending' | 'sent' } | null>(null);
  const [needScreen, setNeedScreen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [acted, setActed] = useState(false);
  const [owner, setOwner] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AiHostConversation[]>([]);
  const [convId, setConvId] = useState(makeId);

  const live = useRef({ messages, persona, user, sharing, voiceOn, convId, owner }); live.current = { ...live.current, persona, user, sharing, voiceOn, convId, owner };
  const lang = useRef<AiHostLanguage>('en');
  const consent = useRef(false);
  const turn = useRef<AbortController | null>(null);
  const share = useMemo(() => createScreenShareSession(), []);
  const pending = useRef<AiHostImageInput | null>(null);
  const [pendingImage, setPendingImage0] = useState<AiHostImageInput | null>(null);
  const setPendingImage = useCallback((i: AiHostImageInput | null) => { pending.current = i; setPendingImage0(i); }, []);

  const askRef = useRef<(q: Ask) => Promise<void>>(async () => undefined);
  const voice = useVoiceSession({
    heard: (clip) => { const image = pending.current; setPendingImage(null); void askRef.current({ audio: clip, image }); },
    silence: () => setError("I didn't hear anything. Tap the mic and speak."),
    cutIn: () => { turn.current?.abort(); turn.current = null; setThinking(false); setQuestion(''); setError(null); },
    tired: () => undefined, // the status line says that the mic is off
  });
  const { startAnswer, addVoice, endAnswer, playClip, stopPlayback, talk, cancelListening, isRecording, isSpeaking, isTalking } = voice;
  const misses = useRef(0); // answers that failed one after the other

  // ---- start ----
  useEffect(() => {
    let on = true;
    void AsyncStorage.multiGet([KEY.consent, KEY.voice, KEY.lang]).then((v) => {
      if (!on) return;
      consent.current = v[0]?.[1] === '1'; const loud = v[1]?.[1] !== '0'; setVoiceOn(loud); if (v[2]?.[1] === 'am') lang.current = 'am';
      return fetchNewUserGreeting(lang.current, 'young_male', loud).then((r) => { // only for people who never talked to Desu
        if (!on || r.skipped || !r.replyText || turn.current) return;
        setAnswer(r.replyText); if (r.audioBase64) playClip(r.audioBase64, r.audioMimeType || 'audio/wav');
      });
    }).catch((e) => { if (on && !turn.current) setError(say(e)); });
    void historyOwner().then(async (o) => { const l = await loadConversations(o); if (on) { setOwner(o); setConversations(l); } });
    if (!isGuest()) void Promise.all([fetchMyProfile(), partnerOverview().catch(() => null)]).then(([p, partner]) => {
      if (on && p) setMe({ id: p.id, displayName: p.display_name || p.username, followersCount: p.followers_count ?? 0, totalViews: p.views_count ?? 0, partnerLevel: partner?.level ? `L${partner.level}` : 'none' });
    }).catch(() => undefined);
    const off = share.onEnded(() => setSharing(false));
    return () => { on = false; off(); turn.current?.abort(); if (live.current.sharing) share.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Leaving Bee Took: the microphone closes at once.
  useEffect(() => onAppActiveChange((a) => { if (!a) { talk(false); void cancelListening(); } }), [cancelListening, talk]);

  const keep = useCallback((q: string, a: string, hasImage: boolean) => {
    const now = Date.now(); const add: AiHostMessage[] = [];
    if (q.trim()) add.push({ id: makeId(), role: 'user', text: q.trim(), createdAt: now, hasImage });
    if (a.trim()) add.push({ id: makeId(), role: 'assistant', text: a.trim(), createdAt: now + 1 });
    if (!add.length) return;
    const all = [...live.current.messages, ...add]; live.current.messages = all; setMessages(all);
    const { owner: o, convId: id } = live.current;
    if (o) void saveConversation(o, { id, title: titleOf(all), updatedAt: now, messages: all }).then(setConversations).catch(() => undefined);
  }, []);

  // ---- more answers ----
  const openOffer = useCallback(async () => {
    if (isGuest()) { setOffer('guest'); return; }
    try { const o = await fetchOffer(); setCredits(o.credits); setOffer(o.packs.length ? o : null); } catch { /* the message about the limit is enough */ }
  }, []);
  const buyLock = useRef(false);
  const buyPack = useCallback(async (p: Pack) => {
    if (buyLock.current || !offer || offer === 'guest') return;
    if (p.coins > offer.coins) { setError(`You need ${formatCoins(p.coins - offer.coins)} more coins.`); return; }
    buyLock.current = true;
    try {
      if (!await showConfirm({ title: `Buy ${p.n} answers?`, message: `${formatCoins(p.coins)} coins will be taken from your wallet.`, ok: 'Buy', cancel: 'Cancel' })) return;
      setBuying(true); setError(null);
      const r = await buyAnswers(p); setCredits(r.credits); setOffer(null);
      const q = blocked.current; blocked.current = null;
      if (q) void askRef.current(q); else setAnswer(`Done. You have ${r.credits} answers.`);
    } catch (e) { const m = (e as Error).message; setError(/coins|price|Desu/i.test(m) ? m : friendlyError(e)); void fetchOffer().then((o) => setOffer(o.packs.length ? o : null)).catch(() => undefined); }
    finally { buyLock.current = false; setBuying(false); }
  }, [offer]);

  // ---- one question ----
  askRef.current = async (q) => {
    turn.current?.abort();
    const ctl = new AbortController(); turn.current = ctl; const mine = () => turn.current === ctl;
    setActed(true); setThinking(true);
    // In an open conversation the sound may turn out to be only noise: then everything on the screen stays as it was.
    const open = !!q.audio; let fresh = false;
    const clear = () => { if (fresh) return; fresh = true; setError(null); setTeam(null); setNeedScreen(false); setCanRead(false); setOffer(null); blocked.current = null; setAnswer(''); };
    if (!open) clear();
    let image = q.image ?? null; let frame = false;
    if (!image && !q.topic && live.current.sharing && isAppActive()) { image = await share.captureFrame().catch(() => null); frame = !!image; }
    if (!mine()) return;
    setQuestion(q.text?.trim() || (q.image ? 'Screenshot sent' : frame ? 'Looking at your screen' : ''));
    // Asked by voice → answered by voice. A written question gets a written answer (faster), with a button to hear it.
    const loud = live.current.voiceOn && (!!q.audio || !!q.topic);
    startAnswer();
    let shown = '';
    try {
      await askDesu(
        { language: lang.current, voicePersona: live.current.persona, user: live.current.user, text: q.text, image, screenFrame: frame, audio: q.audio, includeAudio: loud, topic: q.topic, talk: open },
        {
          onText: (t) => { if (mine() && t) { clear(); shown = t; setThinking(false); setAnswer(t); } },
          onVoice: (i, b64, mime, words) => { if (mine()) addVoice(i, b64, mime, words); },
          onEnd: (e) => {
            if (!mine()) return;
            misses.current = 0;
            if (e.skipped) { setQuestion(''); endAnswer(0); return; }
            clear(); shown = e.replyText; setThinking(false); setAnswer(e.replyText); setQuestion(''); endAnswer(e.voices);
            keep(q.text?.trim() || e.userTranscript || (q.image ? 'Screenshot sent' : ''), e.replyText, !!image);
            const l: AiHostLanguage = /[\u1200-\u137F]/.test(e.replyText) ? 'am' : 'en';
            if (l !== lang.current && !q.topic) { lang.current = l; void AsyncStorage.setItem(KEY.lang, l).catch(() => undefined); }
            if (e.voicePersona) setPersona(e.voicePersona);
            if (typeof e.left === 'number') setLeft(e.left);
            if (typeof e.credits === 'number') setCredits(e.credits);
            setCanRead(!e.voices);
            if (e.askTeam) setTeam({ text: e.askTeam, state: 'ask' });
            else if (e.needsScreenHelp && !live.current.sharing) setNeedScreen(true);
          },
        }, ctl.signal);
    } catch (e) {
      if (!mine() || ctl.signal.aborted) return;
      clear(); stopPlayback(); setQuestion(''); if (!shown) setAnswer(''); setError(say(e));
      if (say(e) === DAILY_LIMIT_MESSAGE || ++misses.current >= 2) talk(false);
      if (say(e) === DAILY_LIMIT_MESSAGE) { blocked.current = { ...q, image: q.image ?? null }; void openOffer(); }
    } finally { if (mine()) { setThinking(false); turn.current = null; } }
  };
  const ask = useCallback((text: string, o: { image?: AiHostImageInput | null; topic?: boolean } = {}) => askRef.current({ text, ...o }), []);

  /** The switch of the microphone. On: a conversation like with a friend, without touching anything. Off: Desu hears nothing. */
  const mic = useCallback(async () => {
    setActed(true); setError(null);
    if (isTalking) { talk(false); return; }
    if (turn.current) { turn.current.abort(); turn.current = null; setThinking(false); }
    stopPlayback(); misses.current = 0;
    const perm = await ensureMicPermission();
    if (perm === 'granted') { setQuestion(''); talk(true); return; }
    if (perm !== 'blocked') { setError('Microphone permission is needed to speak with Desu.'); return; }
    setError('Microphone access is turned off for Bee Took.');
    const open = await showConfirm({ title: 'Allow microphone', message: 'Turn on microphone access for Bee Took in Settings to talk with Desu.', ok: 'Open Settings', cancel: 'Not now' });
    if (open && Platform.OS !== 'web') void Linking.openSettings().catch(() => undefined);
  }, [isTalking, stopPlayback, talk]);

  // ---- screen ----
  const busy = useRef(false);
  const startShare = useCallback(async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true; setNeedScreen(false); setError(null);
    consent.current = true; void AsyncStorage.setItem(KEY.consent, '1').catch(() => undefined);
    try { const ok = await share.start(); setSharing(ok); if (!ok) setError('Screen sharing was not allowed.'); return ok; } finally { busy.current = false; }
  }, [share]);
  const stopShare = useCallback(() => { share.stop(); setSharing(false); }, [share]);

  const pickImage = useCallback(async (): Promise<boolean> => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return false;
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.5 });
      const a = r.canceled ? null : r.assets[0];
      if (!a?.base64) return false;
      setPendingImage({ base64: a.base64, mimeType: a.mimeType || 'image/jpeg', uri: a.uri }); return true;
    } catch { setError('Unable to open the gallery.'); return false; }
  }, [setPendingImage]);

  // ---- hand over to the team, only after the person agrees ----
  const sendTeam = useCallback(async () => {
    if (!team || team.state !== 'ask' || !requireSignIn('action')) return;
    setTeam({ ...team, state: 'sending' });
    try { await sendSupport(`[From Desu AI] ${team.text}`); setTeam({ ...team, state: 'sent' }); } catch { setTeam(team); setError('Not sent. Please try again.'); }
  }, [team]);

  const read = useCallback(async () => {
    setCanRead(false);
    try { const c = await readAloud(answer, persona); if (c) playClip(c.base64, c.mimeType); } catch (e) { setError(say(e)); setCanRead(true); }
  }, [answer, persona, playClip]);
  const toggleVoice = useCallback(() => { const v = !live.current.voiceOn; setVoiceOn(v); if (!v) stopPlayback(); void AsyncStorage.setItem(KEY.voice, v ? '1' : '0').catch(() => undefined); }, [stopPlayback]);

  const show = useCallback((id: string, list: AiHostMessage[]) => {
    turn.current?.abort(); turn.current = null; stopPlayback(); setActed(true); setThinking(false);
    setConvId(id); live.current.messages = list; setMessages(list); setError(null); setQuestion(''); setTeam(null); setCanRead(false);
    setAnswer([...list].reverse().find((m) => m.role === 'assistant')?.text ?? '');
  }, [stopPlayback]);

  return {
    credits, offer, buying, openOffer, buyPack, closeOffer: () => setOffer(null),
    toWallet: () => { setOffer(null); setDesuMode('mini'); openWallet(); }, signUp: () => { setOffer(null); requireSignIn('action'); },
    user, messages, thinking, question, answer, error, left, team, needScreen, sharing, voiceOn, acted, conversations, convId, pendingImage, canRead: canRead && voiceOn && !!answer,
    isRecording, isSpeaking, isTalking, isReplying: voice.isReplying, level: voice.level, micOff: () => talk(false), sendNow: voice.sendNow, canShare: canShareScreen(), needsConsent: () => !consent.current,
    ask, mic, startShare, stopShare, pickImage, setPendingImage, sendTeam, dropTeam: () => setTeam(null), dropNeedScreen: () => setNeedScreen(false), read, toggleVoice, stopPlayback, cancelListening,
    openConversation: (c: AiHostConversation) => show(c.id, c.messages), newConversation: () => show(makeId(), []), clearError: () => setError(null),
  };
}
export type Desu = ReturnType<typeof useDesu>;
