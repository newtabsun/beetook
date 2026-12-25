// One host (mounted once in App) plays the gifts sent from ANY screen via playGift().
// Small gifts run as side banners that count up (GiftLane); from tier 3 up they play in the middle, one after the other (GiftStage, or GiftVideo when the gift has a film).
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { giftLaneBase, onGiftLaneBase, onGiftPlay, type GiftPlay } from '../../lib/giftFx';
import { GiftLane } from './GiftLane';
import { GiftStage } from './GiftStage';
import { GiftVideo } from './GiftVideo';

type Play = GiftPlay & { id: number };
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
  const queue = useRef<GiftPlay[]>([]);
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
  useEffect(() => onGiftPlay((p) => {
    if (p.gift.tier < 3) { add(p); return; }
    const same = queue.current.findIndex((x) => keyOf(x) === keyOf(p));
    if (same >= 0) { queue.current[same] = { ...queue.current[same], qty: queue.current[same].qty + p.qty }; return; }
    if (queue.current.length >= MAX_QUEUE) queue.current.shift();
    queue.current.push(p);
    if (!busy.current) next();
  }), [next, add]);
  return (
    <>
      {lanes.length > 0 && <View pointerEvents="none" style={[fx.lanes, { bottom: Math.min(base ?? Math.max(330, height * 0.42), height - 230) }]}>{lanes.map((x) => <GiftLane key={x.id} play={x.play} count={x.count} slot={x.slot} seed={x.id} leaving={x.leaving} onGone={() => gone(x.id)} />)}</View>}
      {cur && (cur.gift.art?.video ? <GiftVideo key={cur.id} play={cur} seed={cur.id} onEnd={next} /> : <GiftStage key={cur.id} play={cur} seed={cur.id} speed={speed} onEnd={next} />)}
    </>
  );
}

const fx = StyleSheet.create({
  lanes: { position: 'absolute', left: 0, right: 0, height: 66, zIndex: 9998, elevation: 9998 },
});
