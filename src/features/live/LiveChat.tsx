// Live comments: new ones slide in at the bottom, old ones drift up and fade away by themselves. The busier the chat, the
// sooner a comment makes room. A finger on the chat stops it: scroll up and down through everything, and a few seconds after
// letting go it starts to clear again. Movement runs on the UI thread; React only works when a comment comes or goes.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, FlatList, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import type { LiveEvent } from '../../lib/api';

const LEAVE_MS = 650;
const RESUME_MS = 4500;
const FIRST = 6; // comments shown when somebody enters

/** How long a comment stays, by how many are on the screen now. */
export const stayMs = (count: number) => (count <= 2 ? 14_000 : count <= 4 ? 10_000 : count <= 6 ? 7000 : count <= 9 ? 4500 : 2800);

const Row = memo(function Row({ leaving, enter, children }: { leaving: boolean; enter: boolean; children: ReactNode }) {
  const a = useRef(new Animated.Value(enter ? 0 : 1)).current; // 0 = below, 1 = here
  const out = useRef(new Animated.Value(0)).current;           // 1 = gone, a little higher
  useEffect(() => { if (enter) Animated.timing(a, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }).start(); }, [a]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { Animated.timing(out, { toValue: leaving ? 1 : 0, duration: leaving ? LEAVE_MS : 180, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }).start(); }, [leaving, out]);
  return (
    <Animated.View style={{ opacity: Animated.multiply(a, out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })), transform: [{ translateY: Animated.add(a.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }), out.interpolate({ inputRange: [0, 1], outputRange: [0, -26] })) }] }}>
      {children}
    </Animated.View>
  );
});

/** `messages`: newest first. `render` must be stable (useCallback). */
export function LiveChat({ messages, render, onDown, onUp }: { messages: LiveEvent[]; render: (m: LiveEvent) => ReactNode; onDown: (e: GestureResponderEvent) => void; onUp: (e: GestureResponderEvent) => void }) {
  const [paused, setPaused] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const born = useRef(new Map<number, number>()); // when this phone first showed it
  const old = useRef(new Set<number>());          // was there before I came: no entrance movement
  const list = useRef<FlatList<LiveEvent>>(null);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ y: number; t: number } | null>(null);
  const live = useRef({ messages, gone, leaving, paused }); live.current = { messages, gone, leaving, paused };

  if (messages.length) {
    const now = Date.now(); const first = born.current.size === 0;
    messages.forEach((m, i) => {
      if (born.current.has(m.id)) return;
      born.current.set(m.id, first && i >= FIRST ? 0 : now); // long history: only the newest few are shown on entry
      if (first) old.current.add(m.id);
    });
  }
  const visible = useMemo(() => (paused ? messages : messages.filter((m) => !gone.has(m.id) && born.current.get(m.id) !== 0)), [messages, gone, paused]);

  useEffect(() => {
    const t = setInterval(() => {
      const s = live.current;
      if (s.paused) return;
      const now = Date.now();
      const here = s.messages.filter((m) => !s.gone.has(m.id) && !s.leaving.has(m.id) && born.current.get(m.id) !== 0);
      const stay = stayMs(here.length);
      // Oldest first, one after the other: a wave, not a block that vanishes at once.
      const last = here[here.length - 1];
      const burst = here.length > 9 ? here.slice(9).map((m) => m.id) : last && now - (born.current.get(last.id) ?? now) > stay ? [last.id] : [];
      if (!burst.length) return;
      setLeaving((l) => new Set([...l, ...burst]));
      setTimeout(() => { setGone((g) => new Set([...g, ...burst])); setLeaving((l) => { const n = new Set(l); burst.forEach((i) => n.delete(i)); return n; }); }, LEAVE_MS + 40);
    }, 420);
    return () => { clearInterval(t); if (resume.current) clearTimeout(resume.current); };
  }, []);

  const hold = useCallback(() => {
    if (resume.current) { clearTimeout(resume.current); resume.current = null; }
    if (!live.current.paused) { setLeaving(new Set()); setPaused(true); }
  }, []);
  const release = useCallback(() => {
    if (!live.current.paused) return;
    if (resume.current) clearTimeout(resume.current);
    resume.current = setTimeout(() => {
      resume.current = null;
      list.current?.scrollToOffset({ offset: 0, animated: false });
      // The newest few get a fresh start, everything older is put away again.
      const now = Date.now();
      live.current.messages.forEach((m, i) => born.current.set(m.id, i < FIRST ? now : 0));
      setGone(new Set()); setPaused(false);
    }, RESUME_MS);
  }, []);

  const mouse = Platform.OS === 'web' ? { onMouseEnter: hold, onMouseLeave: release } : {};
  return (
    <View testID="live-chat" style={s.box} {...(mouse as object)}
      onTouchStart={(e) => { start.current = { y: e.nativeEvent.pageY, t: Date.now() }; if (live.current.paused) hold(); onDown(e); }}
      onTouchMove={(e) => { const a = start.current; if (a && (Math.abs(e.nativeEvent.pageY - a.y) > 6 || Date.now() - a.t > 250)) hold(); }}
      onTouchEnd={(e) => { onUp(e); release(); }} onTouchCancel={release}>
      <FlatList ref={list} data={visible} inverted scrollEnabled keyExtractor={(m) => String(m.id)} showsVerticalScrollIndicator={false} style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 8 }} initialNumToRender={12} windowSize={5} onScrollBeginDrag={hold} onMomentumScrollEnd={release}
        renderItem={({ item }) => <Row leaving={!paused && leaving.has(item.id)} enter={!old.current.has(item.id) && Date.now() - (born.current.get(item.id) ?? 0) < 1500}>{render(item)}</Row>} />
    </View>
  );
}

const s = StyleSheet.create({ box: { height: 230, flexShrink: 1, justifyContent: 'flex-end', paddingHorizontal: 12 } });
