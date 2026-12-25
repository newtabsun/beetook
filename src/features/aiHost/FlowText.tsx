import { useCallback, useEffect, useRef } from 'react';
import { Platform, ScrollView, Text, type StyleProp, type TextStyle } from 'react-native';

/** Desu speaks about 13 letters a second; people read a little faster. */
const SPEAK = 13; const READ = 16;
const TICK = 50;

/**
 * A long answer moves up softly by itself, at the pace of the voice (or of reading), so the whole of it can be followed.
 * The first touch gives it to the person: from then on it stays where they put it, up or down.
 */
export function FlowText({ text, speaking, height, style, testID, onPress }: { text: string; speaking: boolean; height: number; style: StyleProp<TextStyle>; testID?: string; onPress?: () => void }) {
  const ref = useRef<ScrollView>(null);
  const s = useRef({ y: 0, full: 0, box: 0, own: false, first: '', wait: 0 });
  const live = useRef({ text, speaking }); live.current = { text, speaking };

  // Another answer (not the same one growing) starts at the top again.
  const start = text.slice(0, 12);
  useEffect(() => {
    const c = s.current;
    if (c.first && (start.startsWith(c.first) || c.first.startsWith(start))) { c.first = start; return; }
    c.first = start; c.y = 0; c.own = false; c.wait = 0; ref.current?.scrollTo({ y: 0, animated: false });
  }, [start]);

  useEffect(() => {
    const t = setInterval(() => {
      const c = s.current; const end = c.full - c.box;
      if (c.own || end <= 2 || !c.box) return;
      c.wait += TICK;
      // The first lines are read (or spoken) before anything moves: the eye stays around the middle of the box.
      const perSec = (live.current.speaking ? SPEAK : READ) * (c.full / Math.max(1, live.current.text.length));
      if (c.wait / 1000 * perSec < c.box * 0.55 || c.y >= end) return;
      c.y = Math.min(end, c.y + perSec * TICK / 1000);
      ref.current?.scrollTo({ y: c.y, animated: false });
    }, TICK);
    return () => clearInterval(t);
  }, []);
  const take = useCallback(() => { s.current.own = true; }, []);
  const web = Platform.OS === 'web' ? { onWheel: take, onTouchMove: take, onPointerDown: take } : {};

  return (
    <ScrollView ref={ref} style={{ maxHeight: height }} nestedScrollEnabled showsVerticalScrollIndicator persistentScrollbar scrollEventThrottle={32} onScrollBeginDrag={take}
      onLayout={(e) => { s.current.box = e.nativeEvent.layout.height; }} onContentSizeChange={(_, h) => { s.current.full = h; }} testID={testID ? `${testID}-scroll` : undefined} {...web}>
      <Text selectable={!onPress} onPress={onPress} style={style} testID={testID}>{text}</Text>
    </ScrollView>
  );
}
