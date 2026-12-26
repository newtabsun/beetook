// One host (mounted once in App) plays the gifts sent from ANY screen via playGift().
// Small gifts run as side banners that count up (GiftLane); from tier 3 up they play in the middle, one after the other (GiftStage, or GiftVideo when the gift has a film).
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { giftLaneBase, onGiftLaneBase, onGiftPlay, type GiftPlay } from '../../lib/giftFx';
import { canPlay } from '../../../modules/alpha-video';
import { GiftComing } from './GiftComing';
import { GiftLane } from './GiftLane';
import { giftFile } from './giftFile';
import { GiftStage } from './GiftStage';
import { GiftVideo } from './GiftVideo';

type Ready = GiftPlay & { uri?: string | null };
type Play = Ready & { id: number };
const MAX_QUEUE = 10;

interface Lane { id: number; key: string; play: GiftPlay; count: number; slot: number; leaving: boolean }
const LANES = 2; const HOLD_MS = 2800;
const keyOf = (p: GiftPlay) => `${p.gift.id}|${p.from}|${p.to ?? ''}`;

/** Side banners for small gifts. The same gift from the same person counts up instead of playing again. */
function useLanes() {
  const [lanes, setLanes] = useState<Lane[]>([]);
  const now = useRef<Lane[]>([]); const wait = useRef<GiftPlay[]>([]); const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>()); const seq = useRef(0);
  const set = useCallback((l: Lane[]) => { now.current = l; setLanes(l); }, []);
  const hold = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(id, setTimeout(() => set(now.current.map((x) => (x.id === id ? { ...x, leaving: true } : x))), wait.current.length ? HOLD_MS * 0.55 : HOLD_MS));
  }, [set]);
  const add = useCallback((p: GiftPlay) => {
    const key = keyOf(p); const same = now.current.find((x) => x.key === key && !x.leaving);
    if (same) { set(now.current.map((x) => (x === same ? { ...x, count: x.count + p.qty } : x))); hold(same.id); return; }
    if (now.current.length >= LANES) {
      const w = wait.current.findIndex((x) => keyOf(x) === key);
      if (w >= 0) wait.current[w] = { ...wait.current[w], qty: wait.current[w].qty + p.qty };
      else { if (wait.current.length >= MAX_QUEUE) wait.current.shift(); wait.current.push(p); }
      return;
    }
    const id = ++seq.current; const slot = now.current.some((x) => x.slot === 0) ? 1 : 0;
    set([...now.current, { id, key, play: p, count: p.qty, slot, leaving: false }]); hold(id);
  }, [hold, set]);
  const gone = useCallback((id: number) => { timers.current.delete(id); set(now.current.filter((x) => x.id !== id)); const n = wait.current.shift(); if (n) add(n); }, [add, set]);
  useEffect(() => { const t = timers.current; return () => t.forEach((x) => clearTimeout(x)); }, []);
  return { lanes, add, gone };
}

export function GiftFxHost() {
  const queue = useRef<Ready[]>([]); const coming = useRef<GiftPlay[]>([]); const [load, setLoad] = useState<{ play: GiftPlay; part: number } | null>(null);
  const busy = useRef(false);
  const seq = useRef(0);
  const [cur, setCur] = useState<Play | null>(null);
  const [speed, setSpeed] = useState(1);
  const { lanes, add, gone } = useLanes();
  const { height } = useWindowDimensions();
  const [base, setBase] = useState(giftLaneBase);
  useEffect(() => onGiftLaneBase(setBase), []);
  const next = useCallback(() => {
    const n = queue.current.shift();
    if (!n) { busy.current = false; setCur(null); return; }
    busy.current = true;
    setSpeed(queue.current.length > 3 ? 0.55 : queue.current.length > 1 ? 0.8 : 1);
    setCur({ ...n, id: ++seq.current });
  }, []);
  const line = useCallback((p: Ready) => {
    const same = queue.current.findIndex((x) => keyOf(x) === keyOf(p));
    if (same >= 0) { queue.current[same] = { ...queue.current[same], qty: queue.current[same].qty + p.qty }; return; }
    if (queue.current.length >= MAX_QUEUE) queue.current.shift();
    queue.current.push(p);
    if (!busy.current) next();
  }, [next]);
  useEffect(() => onGiftPlay((p) => {
    if (p.gift.tier < 3) { add(p); return; }
    if (!p.gift.art?.video || !canPlay()) { line(p); return; }
    // A video takes its place in the line once it is loaded; until then the other gifts go on.
    const i = coming.current.findIndex((x) => keyOf(x) === keyOf(p));
    if (i >= 0) { coming.current[i] = { ...coming.current[i], qty: coming.current[i].qty + p.qty }; return; }
    if (coming.current.length >= MAX_QUEUE) { line({ ...p, uri: null }); return; }
    coming.current.push(p); const key = keyOf(p); let part = 0;
    const show = () => { const now = coming.current[0]; if (now && keyOf(now) === key) setLoad({ play: now, part }); };
    const wait = setTimeout(show, 350);
    const ready = (uri: string | null) => {
      clearTimeout(wait); const at = coming.current.findIndex((x) => keyOf(x) === key); const [mine] = coming.current.splice(at, 1);
      setLoad((l) => (l && keyOf(l.play) === key ? (coming.current[0] ? { play: coming.current[0], part: 0 } : null) : l)); line({ ...mine, uri });
    };
    giftFile(p.gift.art, (n) => { part = n; setLoad((l) => (l && keyOf(l.play) === key ? { ...l, part: n } : l)); }).then(ready, () => ready(null));
  }), [line, add]);
  return (
    <>
      {lanes.length > 0 && <View pointerEvents="none" style={[fx.lanes, { bottom: Math.min(base ?? Math.max(330, height * 0.42), height - 230) }]}>{lanes.map((x) => <GiftLane key={x.id} play={x.play} count={x.count} slot={x.slot} seed={x.id} leaving={x.leaving} onGone={() => gone(x.id)} />)}</View>}
      {load && !cur && <GiftComing play={load.play} part={load.part} />}
      {cur && (cur.gift.art?.video ? <GiftVideo key={cur.id} play={cur} uri={cur.uri ?? null} seed={cur.id} onEnd={next} /> : <GiftStage key={cur.id} play={cur} seed={cur.id} speed={speed} onEnd={next} />)}
    </>
  );
}

const fx = StyleSheet.create({
  lanes: { position: 'absolute', left: 0, right: 0, height: 66, zIndex: 9998, elevation: 9998 },
});
