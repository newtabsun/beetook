// The editor: video on top, never covered; below it the timeline with the tools of whatever is selected.
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icons';
import { uploadAudio } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { notify } from '../../lib/notify';
import { useKeyboardPad } from '../../components/KeyboardInset';
import { colors } from '../../theme';
import { CropOverlay, CropPanel, cropOf } from '../editor/CropTool';
import { uid, type MediaEdit, type ObjOverlay, type Seg } from '../editor/edit';
import { PostMedia } from '../editor/PostMedia';
import { DuetIcon, REACT_AT } from '../post/duetIcon';
import type { PostDraft } from '../post/usePosts';
import { findBeat, onBeat } from './beats';
import { canJoin, joinClips } from './clips';
import { useFilm } from './film';
import { effectOf, transOf } from './fx';
import { LiveMarks } from './LiveMarks';
import { bare, clipAt, clipsOf, DUET_MODES, FH, FW, lengthOf, MAX_LEN, MIN_CLIP, photoClips, photoLens, shift, splitAt, upgrade, withClips } from './model';
import { EffectPanel, FilterPanel2, MusicList, Pill, Row, Slide, StickerPanel2, TemplatePanel, TextPanel2, ThemePanel, Title, TransPanel } from './panels';
import { niceTitle, useWave } from './sound';
import { applyTemplate, applyTheme, templateOf, themeLens } from './templates';
import { Timeline, type Sel } from './Timeline';

const MAX_PHOTOS = 35;
type Panel = 'style' | 'music' | 'sound' | 'text' | 'stickers' | 'effects' | 'trans' | 'filters' | 'adjust' | 'format' | 'speed' | 'volume' | 'length' | 'duet';
type Snap = { edit?: MediaEdit; sources: string[] };
type Tool = { id: string; label: string; icon: IconName; run: () => void; off?: boolean; red?: boolean };
const mmss = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const RATES = [0.3, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function Studio({ post, update, busy, onBack, onNext, onDraft, active }: { post: PostDraft; update: (fn: (p: PostDraft) => PostDraft) => void; busy: boolean; onBack: () => void; onNext: () => void; onDraft: () => void; active: boolean }) {
  const photos = post.kind === 'photos';
  const [srcDur, setSrcDur] = useState(0);
  const edit = useMemo(() => upgrade(post.edit, srcDur), [post.edit, srcDur]);
  const clips = useMemo(() => (photos ? photoClips(edit, post.sources.length) : srcDur > 0 ? clipsOf(edit, srcDur) : []), [edit, photos, post.sources.length, srcDur]);
  const total = lengthOf(clips);
  const ready = photos || srcDur > 0;
  // An edit of the older editor is brought into the new form once, so every tool works on it.
  useEffect(() => { if (ready && post.edit && post.edit.v !== 2) update((p) => ({ ...p, edit: upgrade(p.edit, srcDur) })); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- undo ---- */
  const [past, setPast] = useState<Snap[]>([]); const [next, setNext] = useState<Snap[]>([]);
  const cur = useRef<Snap>({ sources: [] }); cur.current = { edit: post.edit, sources: post.sources };
  const lastKey = useRef({ k: '', at: 0 }); const open = useRef<Snap | null>(null);
  const push = (x: Snap) => { setPast((l) => [...l.slice(-49), x]); setNext([]); };
  const write = (p: Partial<MediaEdit>, sources?: string[]) => update((x) => ({ ...x, ...(sources ? { sources } : {}), edit: { ...upgrade(x.edit, srcDur), ...p } }));
  /** `key`: quick changes of the same thing (typing, a slider) are one undo step. */
  const set = (p: Partial<MediaEdit>, o: { key?: string; sources?: string[] } = {}) => {
    const n = Date.now(); const joinUp = !!o.key && lastKey.current.k === o.key && n - lastKey.current.at < 1200;
    if (!joinUp && !open.current) push(cur.current);
    lastKey.current = { k: o.key ?? '', at: n }; write(p, o.sources);
  };
  const begin = () => { open.current = cur.current; }; const touched = useRef(0); const end = () => { touched.current = Date.now(); if (open.current && open.current.edit !== cur.current.edit) push(open.current); open.current = null; };
  const jump = (from: Snap[], put: (f: (l: Snap[]) => Snap[]) => void, other: (f: (l: Snap[]) => Snap[]) => void) => { const x = from[from.length - 1]; if (!x) return; put((l) => l.slice(0, -1)); other((l) => [...l, cur.current]); lastKey.current.k = ''; setSel(null); setPanel(null); update((p) => ({ ...p, edit: x.edit, sources: x.sources })); };
  const undo = () => jump(past, setPast, setNext); const redo = () => jump(next, setNext, setPast);

  /* ---- playing ---- */
  const [now, setNow] = useState(0); const [playing, setPlaying] = useState(true); const [seekTo, setSeekTo] = useState<{ t: number } | null>(null);
  const asked = useRef({ t: 0, at: 0 });
  const seek = (t: number, keep = false) => { const v = Math.max(0, Math.min(total - 0.03, t)); if (!keep) setPlaying(false); setNow(v); asked.current = { t: v, at: Date.now() }; setSeekTo({ t: v }); };
  const progress = (t: number) => { if (Date.now() - asked.current.at < 700 && Math.abs(t - asked.current.t) > 0.25) return; setNow(t); };
  const again = (t = now) => setTimeout(() => seek(Math.min(t, total), playing), 0); // after a change of the clips

  /* ---- selection ---- */
  const [sel, setSelRaw] = useState<Sel>(null); const [panel, setPanel] = useState<Panel | null>(null); const [fresh, setFresh] = useState(false); const [work, setWork] = useState<string | null>(null);
  const setSel = (x: Sel) => { setSelRaw(x); if (x?.k === 'cut') { setPlaying(false); setPanel('trans'); } else if (x?.k === 'sound') setPanel(edit.soundUrl ? 'sound' : 'music'); else setPanel(null); };
  const close = () => { setPanel(null); if (sel?.k === 'cut' || sel?.k === 'sound') setSelRaw(null); };
  const ci = sel?.k === 'clip' && clips[sel.i] ? sel.i : null; const clip = ci != null ? clips[ci] : null;
  const mark = sel?.k === 'mark' ? edit.overlays?.find((o) => o.id === sel.id) : undefined;
  const fx = sel?.k === 'fx' ? edit.fx?.find((f) => f.id === sel.id) : undefined;

  /* ---- clips ---- */
  const film = useFilm(photos ? null : post.sources[0], srcDur);
  const stills = photos ? post.sources : [film.at(srcDur * 0.3), film.at(srcDur * 0.6)].filter((x): x is string => !!x);
  /** Writes new clips; texts and effects behind the changed place move with the picture. */
  const cut = (list: Seg[], from = 0, by = 0) => { const len = lengthOf(clipsOf({ v: 2, segments: list }, srcDur)); set({ ...withClips(list), ...(by ? shift(edit, from, by, len) : {}), template: undefined }); again(); };
  const lens = photoLens(edit, post.sources.length);
  const pics = (sources: string[], l: number[], tr: (string | undefined)[], from = 0, by = 0) => { set({ lens: l, photoTr: tr, ...(by ? shift(edit, from, by, l.reduce((a, b) => a + b, 0)) : {}) }, { sources }); again(); };
  const trs = Array.from({ length: post.sources.length }, (_, i) => edit.photoTr?.[i]);
  const split = () => { const at = splitAt(clips, now); if (!at) { notify('Move the needle inside a clip first'); return; } cut(at); setSelRaw({ k: 'clip', i: clipAt(clips, now) + 1 }); };
  const remove = (i: number) => {
    if (clips.length < 2) { notify(photos ? 'At least one photo is needed' : 'At least one clip is needed'); return; }
    const c = clips[i]; const no = <X,>(l: X[]) => l.filter((_, j) => j !== i);
    if (photos) pics(no(post.sources), no(lens), no(trs), c.a, -(c.b - c.a)); else cut(no(clips).map(bare), c.a, -(c.b - c.a));
    setSelRaw(null);
  };
  const copy = (i: number) => {
    const c = clips[i]; const dup = <X,>(l: X[]) => [...l.slice(0, i + 1), l[i], ...l.slice(i + 1)];
    if (total + c.b - c.a > MAX_LEN) { notify('A video can be up to 10 minutes'); return; }
    if (photos) { if (post.sources.length >= MAX_PHOTOS) { notify(`Up to ${MAX_PHOTOS} photos`); return; } pics(dup(post.sources), dup(lens), dup(trs), c.b, c.b - c.a); } else cut(dup(clips.map(bare)), c.b, c.b - c.a);
    setSelRaw({ k: 'clip', i: i + 1 });
  };
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= clips.length) return; const sw = <X,>(l: X[]) => { const o = [...l]; [o[i], o[j]] = [o[j], o[i]]; return o; }; if (photos) pics(sw(post.sources), sw(lens), trs); else { const l = clips.map(bare); const a = { ...l[i], tr: l[j].tr, td: l[j].td }; const b = { ...l[j], tr: l[i].tr, td: l[i].td }; l[i] = b; l[j] = a; cut(l); } setSelRaw({ k: 'clip', i: j }); };
  const trim = (i: number, side: 'l' | 'r', sec: number) => {
    const c = clips[i];
    if (photos) { const l = [...lens]; const n = Math.max(0.3, Math.min(20, l[i] + (side === 'l' ? -sec : sec))); const by = n - l[i]; l[i] = r3(n); pics(post.sources, l, trs, c.b, by); return; }
    const g = bare(c); const min = MIN_CLIP * c.sp;
    if (side === 'l') g.s = r3(Math.max(0, Math.min(c.e - min, c.s + sec * c.sp))); else g.e = r3(Math.min(srcDur, Math.max(c.s + min, c.e + sec * c.sp)));
    const by = (g.e - g.s) / c.sp - (c.b - c.a);
    cut(clips.map((x, j) => (j === i ? g : bare(x))), side === 'l' && by < 0 ? c.a - by : c.b, by);
  };
  const rate = (sp: number, all: boolean) => { const list = clips.map((c, i) => { const g = bare(c); if (all || i === ci) { if (sp === 1) delete g.sp; else g.sp = sp; } return g; }); const c = ci != null ? clips[ci] : null; const by = c && !all ? (c.e - c.s) / sp - (c.b - c.a) : 0; cut(list, c?.b ?? 0, by); };
  const loud = (v: number) => { if (ci == null) return; set(withClips(clips.map((c, i) => { const g = bare(c); if (i === ci) { if (v === 1) delete g.vol; else g.vol = v; } return g; })), { key: `vol${ci}` }); };
  const change = (type: string, all: boolean) => {
    const at = sel?.k === 'cut' ? sel.i : 1; const v = type || undefined;
    if (photos) set({ photoTr: trs.map((x, i) => (i > 0 && (all || i === at) ? v : x)) });
    else set(withClips(clips.map((c, i) => { const g = bare(c); if (i > 0 && (all || i === at)) { if (v) g.tr = v; else { delete g.tr; delete g.td; } } return g; })));
    if (clips[at]) { seek(Math.max(0, clips[at].a - 0.6), true); setPlaying(true); }
  };
  const more = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: photos ? ['images'] : ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: photos ? Math.max(1, MAX_PHOTOS - post.sources.length) : 10, quality: 1 });
    if (r.canceled || !r.assets.length) return;
    if (photos) { const add = r.assets.map((a) => a.uri).slice(0, MAX_PHOTOS - post.sources.length); const all = [...post.sources, ...add]; const l = (edit.themeId && themeLens(edit.themeId, all.length, edit.beat)) || [...lens, ...add.map(() => lens[lens.length - 1] ?? 2)]; pics(all, l, [...trs, ...add.map(() => undefined)]); return; }
    setPlaying(false); setWork('Adding clips · 0%');
    try {
      const j = await joinClips([{ uri: post.sources[0] }, ...r.assets.map((a) => ({ uri: a.uri, photo: a.type !== 'video' }))], (n) => setWork(`Adding clips · ${Math.round(n)}%`));
      // The first part of the new file is the whole old one, so the clips made so far stay as they are.
      const old = clips.map((c) => { const g = bare(c); g.e = Math.min(g.e, j.segs[0].e); return g; });
      set({ ...withClips([...old, ...j.segs.slice(1)]), template: undefined }, { sources: [j.uri] });
    } catch (e) { notify('Could not add the clips', friendlyError(e)); } finally { setWork(null); }
  };
  const swap = async (i: number) => { const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }); if (!r.canceled && r.assets[0]) set({}, { sources: post.sources.map((u, j) => (j === i ? r.assets[0].uri : u)) }); };

  /* ---- texts, stickers, pictures, effects ---- */
  const setMark = (id: string, p: Partial<ObjOverlay>) => ({ overlays: (edit.overlays ?? []).map((o) => (o.id === id ? { ...o, ...p } : o)) });
  const addMark = (o: Partial<ObjOverlay> & Pick<ObjOverlay, 'kind' | 'content'>) => {
    const id = uid('m'); const a = Math.min(now, Math.max(0, total - 1)); const whole = total <= 4;
    set({ overlays: [...(edit.overlays ?? []), { x: 50, y: 40, size: 32, opacity: 100, rotate: 0, start: whole ? 0 : r3(a), end: r3(whole ? total : Math.min(total, a + 3)), ...o, id }] });
    setPlaying(false); setSelRaw({ k: 'mark', id }); if (!whole) seek(Math.min(a + 0.5, total)); return id;
  };
  const dropMark = (id: string) => { set({ overlays: edit.overlays?.filter((o) => o.id !== id) }); setSelRaw(null); setPanel(null); };
  const addText = () => { addMark({ kind: 'text', content: 'Your text', color: '#FFFFFF', bg: 'outline', size: 34, anim: 'pop' }); setFresh(true); setPanel('text'); };
  const addPicture = async () => { const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 }); if (!r.canceled && r.assets[0]) addMark({ kind: 'media', mediaType: 'image', content: r.assets[0].uri, size: 45, anim: 'fade' }); };
  const pickFx = (type: string) => {
    if (fx) { set({ fx: edit.fx!.map((f) => (f.id === fx.id ? { ...f, type } : f)) }); seek(fx.at, true); setPlaying(true); return; }
    const id = uid('fx'); const a = r3(Math.min(now, Math.max(0, total - 0.5))); set({ fx: [...(edit.fx ?? []), { id, type, at: a, dur: r3(Math.min(3, total - a)) }] }); setSelRaw({ k: 'fx', id }); seek(a, true); setPlaying(true);
  };

  /* ---- music ---- */
  const { wave, busy: listening } = useWave(edit.soundUrl);
  const beatInfo = useMemo(() => (wave ? findBeat(wave) : null), [wave]);
  const synced = !!edit.beat && !!edit.soundUrl;
  const beats = useMemo(() => (synced && total ? Array.from({ length: Math.min(600, Math.floor(total / edit.beat!) + 1) }, (_, i) => r3(i * edit.beat!)) : []), [synced, total, edit.beat]);
  /** Everything made by a theme or template is made again for the new beat. */
  const remake = (e: MediaEdit): Partial<MediaEdit> => { if (photos) { const l = e.themeId ? themeLens(e.themeId, post.sources.length, e.beat) : undefined; return l ? { lens: l } : {}; } const t = templateOf(e.template); return t ? applyTemplate(e, srcDur, t) : {}; };
  const toBeat = (from = edit.soundStart ?? 0) => { if (!beatInfo) return; const p = { beat: beatInfo.beat, soundStart: onBeat(beatInfo, from) }; set({ ...p, ...remake({ ...edit, ...p }) }); again(0); };
  // A new song: find its beat and line everything up with it.
  const syncNew = useRef(false);
  useEffect(() => { if (syncNew.current && beatInfo) { syncNew.current = false; if (beatInfo.sure > 0.25) { const p = { beat: beatInfo.beat, soundStart: onBeat(beatInfo, 0) }; write({ ...p, ...remake({ ...edit, ...p }) }); again(0); } } }, [beatInfo]); // eslint-disable-line react-hooks/exhaustive-deps
  const useSong = (url: string, title: string, id?: string) => { syncNew.current = true; set({ soundUrl: url, soundTitle: title, soundId: id, soundDuration: undefined, soundStart: 0, soundLoop: true, soundFade: 1.5, soundVolume: edit.soundVolume ?? 1, beat: undefined, ...(photos ? { muted: false } : { mix: true }) }); setSelRaw({ k: 'sound' }); setPanel('sound'); seek(0, true); setPlaying(true); };
  const [loading, setLoading] = useState(false);
  const fromPhone = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true }); const a = r.canceled ? null : r.assets?.[0]; if (!a) return;
    setLoading(true);
    try { useSong(await uploadAudio(a.uri, a.name, (a as { file?: Blob }).file ?? null), a.name); } catch (e) { notify('Could not add this music', friendlyError(e)); } finally { setLoading(false); }
  };

  /* ---- tools ---- */
  const t = (id: string, label: string, icon: IconName, run: () => void, more2: Partial<Tool> = {}): Tool => ({ id, label, icon, run, ...more2 });
  const tools: Tool[] = clip && ci != null ? [
    ...(photos ? [t('length', 'Length', 'clock', () => setPanel('length')), t('swap', 'Replace', 'image', () => void swap(ci))] : [t('split', 'Split', 'scissors', split), t('speed', 'Speed', 'gauge', () => setPanel('speed')), t('volume', 'Volume', 'volume', () => setPanel('volume'))]),
    ...(ci > 0 ? [t('trans', 'Transition', 'wand', () => setSel({ k: 'cut', i: ci }))] : []),
    t('copy', 'Copy', 'copy', () => copy(ci)), t('left', 'Earlier', 'back', () => move(ci, -1), { off: ci === 0 }), t('right', 'Later', 'arrow', () => move(ci, 1), { off: ci === clips.length - 1 }), t('del', 'Delete', 'trash', () => remove(ci), { red: true }),
  ] : mark ? [
    t('edit', mark.kind === 'text' ? 'Edit text' : 'Adjust', mark.kind === 'text' ? 'type' : 'sliders', () => { setFresh(false); setPanel('text'); }), t('whole', 'Whole video', 'clock', () => set(setMark(mark.id, { start: 0, end: r3(total) }))),
    t('copy', 'Copy', 'copy', () => { const { id: _i, ...o } = mark; const id = uid('m'); set({ overlays: [...edit.overlays!, { ...o, id, x: Math.min(95, o.x + 5), y: Math.min(95, o.y + 5) }] }); setSelRaw({ k: 'mark', id }); }), t('del', 'Delete', 'trash', () => dropMark(mark.id), { red: true }),
  ] : fx ? [
    t('fx', 'Change', 'sparkles', () => setPanel('effects')), t('whole', 'Whole video', 'clock', () => set({ fx: edit.fx!.map((f) => (f.id === fx.id ? { ...f, at: 0, dur: r3(total) } : f)) })),
    t('copy', 'Copy', 'copy', () => { const id = uid('fx'); const a = Math.min(total - 0.2, fx.at + fx.dur); set({ fx: [...edit.fx!, { ...fx, id, at: r3(a), dur: r3(Math.min(fx.dur, total - a)) }] }); setSelRaw({ k: 'fx', id }); }), t('del', 'Delete', 'trash', () => { set({ fx: edit.fx!.filter((f) => f.id !== fx.id) }); setSelRaw(null); }, { red: true }),
  ] : [
    t('style', photos ? 'Themes' : 'Templates', 'wand', () => setPanel('style')),
    ...(edit.duet ? [t('duet', 'Duet', 'columns', () => setPanel('duet'))] : []),
    ...(photos ? [] : [t('split', 'Split', 'scissors', split)]),
    t('music', 'Music', 'music', () => setSel({ k: 'sound' })), t('text', 'Text', 'type', addText), t('stickers', 'Stickers', 'smile', () => setPanel('stickers')), t('effects', 'Effects', 'sparkles', () => setPanel('effects')),
    t('picture', 'Picture', 'layers', () => void addPicture()), t('filters', 'Filters', 'palette', () => setPanel('filters')), t('adjust', 'Adjust', 'sliders', () => setPanel('adjust')), t('format', 'Format', 'crop', () => { setPlaying(false); setPanel('format'); }),
  ];

  // The back button of the phone closes the panel, then the selection, and only then asks about leaving.
  const back = useRef<() => boolean>(() => false); back.current = () => { if (!active) return false; if (work) return true; if (panel) { close(); return true; } if (sel) { setSel(null); return true; } onBack(); return true; };
  useEffect(() => { if (Platform.OS !== 'android') return undefined; const h = BackHandler.addEventListener('hardwareBackPress', () => back.current()); return () => h.remove(); }, []);

  /* ---- layout ---- */
  const [box, setBox] = useState({ w: 0, h: 0 }); const [wide, setWide] = useState(0); const { pad, open: typing, onLayout: onRoot } = useKeyboardPad();
  const fits = Math.min(box.w / FW, box.h / FH);
  // While typing little room is left above the keyboard: the video keeps its size and slides until the text is in view.
  const big = useRef({ w: 0, k: 0 }); if (big.current.w !== box.w) big.current = { w: box.w, k: 0 }; big.current.k = Math.max(big.current.k, fits);
  const writing = panel === 'text' && box.h > 0 && fits < big.current.k * 0.8; const k = writing ? big.current.k : fits;
  const over = Math.max(0, (FH * k - box.h) / 2); const slide = writing && mark ? Math.max(-over, Math.min(over, (0.5 - mark.y / 100) * FH * k)) : 0;
  const cropping = panel === 'format';
  // While cropping the whole picture is shown, with the frame to pull over it.
  const seen = useMemo(() => (cropping ? { ...edit, cropRect: undefined, crop: undefined, fx: undefined } : edit), [edit, cropping]);
  const LOW = typing && panel ? 190 : 262;
  const sheet = panel && (
    <View style={{ height: LOW, paddingTop: 10 }} testID={`panel-${panel}`}>
      {panel === 'style' && (photos ? <ThemePanel edit={edit} pics={post.sources} onPick={(id) => { set(applyTheme(edit, id, post.sources.length)); seek(0, true); setPlaying(true); }} />
        : <TemplatePanel edit={edit} still={stills} onPick={(id) => { set(applyTemplate(edit, srcDur, templateOf(id) ?? null)); seek(0, true); setPlaying(true); }} />)}
      {panel === 'style' && !edit.soundUrl && <Pressable onPress={() => setSel({ k: 'sound' })} style={st.tip}><Icon name="music" size={14} color={colors.primary} /><Text style={st.tipT}>Add music, the cuts follow its beat</Text></Pressable>}
      {panel === 'music' && <MusicList busy={loading} onFile={() => void fromPhone()} onPick={(x) => useSong(x.audio_url, niceTitle(x.title), x.id)} />}
      {panel === 'sound' && (
        <ScrollView contentContainerStyle={{ gap: 10 }}>
          <Row><Pill icon="music" label={niceTitle(edit.soundTitle ?? 'Music').slice(0, 24)} onPress={() => setPanel('music')} /><Pill on={synced} icon="check" label={listening ? 'Finding the beat…' : beatInfo ? (synced ? `On beat · ${Math.round(60 / edit.beat!)} BPM` : 'Match the beat') : 'No clear beat'} onPress={() => (synced ? set({ beat: undefined }) : toBeat())} /><Pill on={edit.soundLoop !== false} label="Repeat" onPress={() => set({ soundLoop: edit.soundLoop === false })} /><Pill on={!!edit.soundFade} label="Fade out" onPress={() => set({ soundFade: edit.soundFade ? 0 : 1.5 })} />
            <Pill icon="trash" label="Remove" onPress={() => { set({ soundUrl: undefined, soundTitle: undefined, soundId: undefined, soundStart: undefined, soundFade: undefined, soundLoop: undefined, soundDuration: undefined, mix: undefined, beat: undefined }); close(); }} /></Row>
          <Slide label="Music" value={edit.soundVolume ?? 1} min={0} max={1} onChange={(v) => set({ soundVolume: v }, { key: 'sv' })} />
          {!photos && <Slide label="Video sound" value={edit.muted ? 0 : edit.volume ?? 1} min={0} max={1} onChange={(v) => set({ volume: v, muted: v === 0 }, { key: 'ov' })} />}
          {wave && <Slide label="Start at" value={edit.soundStart ?? 0} min={0} max={Math.max(1, wave.all.length / wave.rate - 2)} step={0.1} show={mmss} onStart={begin} onEnd={() => { if (synced && beatInfo) write({ soundStart: onBeat(beatInfo, cur.current.edit?.soundStart ?? 0) }); end(); seek(0, true); setPlaying(true); }} onChange={(v) => write({ soundStart: v })} />}
        </ScrollView>
      )}
      {panel === 'text' && mark && <TextPanel2 o={mark} focus={fresh} onChange={(p, key) => { set(setMark(mark.id, p), { key: `${mark.id}${key}` }); if (key === 'anim') { seek(mark.start ?? 0, true); setPlaying(true); } }} />}
      {panel === 'stickers' && <StickerPanel2 onAdd={(o) => { addMark(o); setPanel(null); }} />}
      {panel === 'effects' && <><Title>{fx ? effectOf(fx.type)?.name ?? transOf(fx.type)?.name ?? 'Effect' : 'Added at the needle, pull it longer below'}</Title><EffectPanel value={fx?.type} still={stills} onPick={pickFx} /></>}
      {panel === 'trans' && sel?.k === 'cut' && (() => { const v = photos ? trs[sel.i] : clips[sel.i]?.tr; return <>
        <TransPanel photos={photos} pics={photos ? [post.sources[sel.i - 1], post.sources[sel.i]] : stills} value={v} onPick={(id) => change(id, false)} />
        <View style={{ height: 10 }} /><Row><Pill label="Use for all" icon="check" onPress={() => change(v ?? '', true)} /></Row>
        {!photos && !!v && <Slide label="Length" value={clips[sel.i].td ?? 0.5} min={0.2} max={1.5} step={0.05} show={(x) => `${x.toFixed(2)}s`} onChange={(x) => set(withClips(clips.map((c, i) => ({ ...bare(c), ...(i === sel.i ? { td: x } : {}) }))), { key: 'td' })} />}</>; })()}
      {panel === 'filters' && <FilterPanel2 edit={edit} still={stills} onPick={(filter) => set({ filter })} />}
      {panel === 'adjust' && <View style={{ gap: 8 }}>{(['brightness', 'contrast', 'saturation'] as const).map((n) => <Slide key={n} label={n[0].toUpperCase() + n.slice(1)} value={edit[n] ?? 1} min={0.5} max={1.5} onChange={(v) => set({ [n]: v }, { key: n })} />)}<Row><Pill label="Reset" onPress={() => set({ brightness: undefined, contrast: undefined, saturation: undefined })} /></Row></View>}
      {panel === 'format' && <ScrollView contentContainerStyle={{ gap: 10, paddingHorizontal: 12 }}><Row><Pill on={edit.fit !== 'fit'} label="Fill the screen" onPress={() => set({ fit: undefined })} /><Pill on={edit.fit === 'fit'} label="Whole picture, blurred sides" onPress={() => set({ fit: 'fit' })} /></Row><CropPanel edit={edit} set={(p) => set(p, { key: 'crop' })} frame={{ w: FW, h: FH }} /></ScrollView>}
      {panel === 'speed' && clip && <View style={{ gap: 14 }}><Row>{RATES.map((r) => <Pill key={r} on={Math.abs(clip.sp - r) < 0.01} label={`${r}x`} onPress={() => rate(r, false)} />)}</Row><Row><Pill label="Use for all clips" icon="check" onPress={() => rate(clip.sp, true)} /></Row><Title>{`${(clip.b - clip.a).toFixed(1)}s after the change of speed`}</Title></View>}
      {panel === 'volume' && clip && <Slide label="Clip" value={clip.vol} min={0} max={1} onChange={loud} />}
      {panel === 'length' && clip && ci != null && <View style={{ gap: 12 }}><Slide label="Photo" value={lens[ci]} min={0.3} max={10} step={0.1} show={(v) => `${v.toFixed(1)}s`} onChange={(v) => { const l = [...lens]; l[ci] = v; set({ lens: l }, { key: `len${ci}` }); }} /><Row><Pill label="Use for all photos" icon="check" onPress={() => set({ lens: lens.map(() => lens[ci]) })} /></Row></View>}
      {panel === 'duet' && edit.duet && <View style={{ gap: 12 }}><Row>{DUET_MODES.map((m) => { const on = (edit.duet!.mode ?? 'pip') === m.id; return <Pressable key={m.id} accessibilityLabel={m.name} onPress={() => set({ duet: { ...edit.duet!, ...(m.id === 'react' ? REACT_AT : {}), mode: m.id } })} style={[st.lay, on && { backgroundColor: colors.primary }]}><DuetIcon mode={m.id} on={on} /><Text style={[st.toolT, on && { color: '#000' }]}>{m.name}</Text></Pressable>; })}</Row>
        <Slide label="Other video" value={edit.duet.vol ?? 1} min={0} max={1} onChange={(v) => set({ duet: { ...edit.duet!, vol: v } }, { key: 'dv' })} /><Slide label="My sound" value={edit.muted ? 0 : edit.volume ?? 1} min={0} max={1} onChange={(v) => set({ volume: v, muted: v === 0 }, { key: 'ov' })} />
        {(edit.duet.mode ?? 'pip') !== 'side' && edit.duet.mode !== 'stack' && <Slide label="Window" value={edit.duet.scale} min={0.25} max={0.7} onChange={(v) => { const h = (v * FW) / (9 / 16) / FH; set({ duet: { ...edit.duet!, scale: v, x: Math.min(edit.duet!.x, 1 - v), y: Math.max(0, Math.min(edit.duet!.y, 1 - h)) } }, { key: 'ds' }); }} />}</View>}
    </View>
  );

  return (
    <View style={[st.root, pad ? { paddingBottom: pad } : null]} onLayout={(e) => { setWide(e.nativeEvent.layout.width); onRoot(e); }}>
      <View style={st.top}>
        <Pressable accessibilityLabel="Back to camera" onPress={onBack} style={st.round}><Icon name="back" size={20} /></Pressable>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Pressable accessibilityLabel="Undo" disabled={!past.length} onPress={undo} style={[st.round, !past.length && st.off]}><Icon name="rotateL" size={18} /></Pressable>
          <Pressable accessibilityLabel="Redo" disabled={!next.length} onPress={redo} style={[st.round, !next.length && st.off]}><Icon name="rotateR" size={18} /></Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Pressable accessibilityLabel="Save draft" disabled={busy} onPress={onDraft} style={st.draft}><Text style={st.draftT}>{busy ? 'Saving…' : 'Draft'}</Text></Pressable>
          <Pressable accessibilityLabel="Next" onPress={() => { setPlaying(false); setSel(null); onNext(); }} style={st.next}><Text style={st.nextT}>Next</Text></Pressable>
        </View>
      </View>

      <View style={st.stage} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {k > 0 && (
          <Pressable testID="stage" accessibilityLabel="Preview" onPress={() => { if (Date.now() - touched.current < 400) return; if (mark || panel === 'text') { setSelRaw(null); setPanel(null); } }} style={{ width: FW * k, height: FH * k, flexShrink: 0, borderRadius: 10, overflow: 'hidden', transform: [{ translateY: slide }] }}>
            <PostMedia kind={post.kind} sources={post.sources} edit={seen} width={FW * k} height={FH * k} active={active} sound hold={!playing || !active} seekTo={seekTo} onProgress={progress} onSource={setSrcDur}
              stage={{ still: stills[0], marks: cropping ? <View /> : <LiveMarks edit={edit} t={now} total={total} playing={playing} k={k} sel={mark?.id ?? null} onSelect={(id) => { setPlaying(false); if (mark?.id !== id) setSel({ k: 'mark', id }); }} onStart={begin} onEnd={end} onLive={(id, p) => write(setMark(id, p))} onDelete={dropMark} /> }} />
            {cropping && !(edit.rotate) && edit.fit !== 'fit' && <CropOverlay rect={cropOf(edit)} aspect={edit.cropAspect ?? 0} W={FW * k} H={FH * k} onChange={(r) => set({ cropRect: r, crop: undefined }, { key: 'crop' })} />}
            {!ready && <View style={st.wait}><ActivityIndicator color={colors.primary} /></View>}
          </Pressable>
        )}
      </View>

      <View style={st.bar}>
        <Text testID="time" style={st.time}>{mmss(Math.min(now, total))} <Text style={{ color: 'rgba(255,255,255,0.45)' }}>/ {mmss(total)}</Text></Text>
        <Pressable accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={() => { if (!playing && now >= total - 0.06) seek(0, true); setPlaying((p) => !p); }} style={st.play}>{playing ? <View style={{ flexDirection: 'row', gap: 4 }}><View style={st.pz} /><View style={st.pz} /></View> : <Icon name="play" size={18} color="#000" fill="#000" />}</Pressable>
        {panel ? <Pressable accessibilityLabel="Done" onPress={close} style={st.done}><Icon name="check" size={16} color="#000" strokeWidth={3} /><Text style={st.nextT}>Done</Text></Pressable>
          : sel ? <Pressable accessibilityLabel="Back to all tools" onPress={() => setSel(null)} style={st.draft}><Text style={st.draftT}>All tools</Text></Pressable> : <View style={{ width: 86 }} />}
      </View>

      {sheet || (
        <View style={{ height: LOW }}>
          {wide > 0 && <Timeline width={wide} height={LOW - 66} edit={edit} clips={clips} photos={photos ? post.sources : undefined} total={total} now={now} film={film} wave={wave} beats={beats} sel={sel} onSel={(x) => { setPlaying(false); setSel(x); }} onSeek={seek} onTrim={trim}
            onMark={(id, a, b) => set(setMark(id, { start: r3(a), end: r3(b) }))} onFx={(id, a, b) => set({ fx: edit.fx!.map((f) => (f.id === id ? { ...f, at: r3(a), dur: r3(b - a) } : f)) })}
            onAdd={photos || canJoin ? () => void more() : undefined} addLabel={photos ? 'Add photos' : 'Add clips'} soundTitle={edit.soundTitle ? niceTitle(edit.soundTitle) : undefined} />}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, height: 66, backgroundColor: '#17171a' }} contentContainerStyle={{ paddingHorizontal: 6, alignItems: 'center' }}>
            {tools.map((x) => <Pressable key={x.id} accessibilityLabel={x.label} disabled={x.off || !ready} onPress={x.run} style={[st.tool, (x.off || !ready) && st.off]}><Icon name={x.icon} size={20} color={x.red ? '#FF5A74' : '#fff'} /><Text numberOfLines={1} style={[st.toolT, x.red && { color: '#FF5A74' }]}>{x.label}</Text></Pressable>)}
          </ScrollView>
        </View>
      )}
      {work && <View style={st.work}><ActivityIndicator color={colors.primary} size="large" /><Text style={st.workT}>{work}</Text></View>}
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { paddingTop: 10, paddingHorizontal: 10, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }, off: { opacity: 0.3 },
  draft: { height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center' }, draftT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  next: { height: 34, paddingHorizontal: 18, borderRadius: 17, backgroundColor: colors.primary, justifyContent: 'center' }, nextT: { color: '#000', fontWeight: '900', fontSize: 13 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  wait: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  time: { color: '#fff', fontWeight: '800', fontSize: 12, width: 104, fontVariant: ['tabular-nums'] },
  play: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, pz: { width: 4, height: 14, borderRadius: 1, backgroundColor: '#000' },
  done: { flexDirection: 'row', gap: 5, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: colors.primary, alignItems: 'center' },
  tool: { width: 72, height: 60, alignItems: 'center', justifyContent: 'center', gap: 5 }, toolT: { color: '#fff', fontSize: 11, fontWeight: '700' },
  lay: { alignItems: 'center', gap: 4, padding: 8, minWidth: 64, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginHorizontal: 12, height: 38, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,165,0,0.14)' }, tipT: { color: '#fff', fontSize: 12, fontWeight: '700' },
  work: { ...StyleSheet.absoluteFill, zIndex: 40, backgroundColor: 'rgba(0,0,0,0.78)', alignItems: 'center', justifyContent: 'center', gap: 14 }, workT: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
