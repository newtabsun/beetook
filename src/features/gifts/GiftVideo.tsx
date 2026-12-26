// The biggest gifts: a video with real transparency over the whole width, standing on the bottom of the screen.
// Slow line, old phone or broken file: the same gift plays as a picture (GiftStage) instead of keeping people waiting.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AlphaVideo, canPlay } from '../../../modules/alpha-video';
import { formatCoins } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { giftFile } from './giftFile';
import { giftSoundVolume } from './giftSound';
import { curve, easeOut, smooth, span, turn } from './fxMath';
import { GiftStage } from './GiftStage';

const WAIT_MS = 6000; // for the file and the first picture
const MAX_MS = 14_000; // whatever happens, the next gift gets its turn
const THROW_MS = 850; const FADE_MS = 520; const LAND = 0.7;
/** Thrown in from a lower corner (side -1 left, 1 right): flies in a bow, grows, lands a little too big and settles. */
const thrown = (p: Animated.Value, W: number, H: number, side: number) => [
  { translateX: curve(p, (t) => side * W * 0.95 * (1 - easeOut(span(t, 0, LAND)))) },
  { translateY: curve(p, (t) => { const k = span(t, 0, LAND); return H * (0.42 * (1 - k) ** 2 - 0.5 * k * (1 - k)); }) },
  { translateY: H / 2 }, { rotate: turn(p, (t) => side * 24 * (1 - smooth(span(t, 0, LAND)))) },
  { scale: curve(p, (t) => 0.22 + 0.86 * smooth(span(t, 0, LAND)) - 0.08 * smooth(span(t, LAND, 1))) }, { translateY: -H / 2 },
];
export function GiftVideo({ play, seed, onEnd }: { play: GiftPlay; seed: number; onEnd: () => void }) {
  const { width } = useWindowDimensions(); const W = Math.min(width, 430); const H = (W * 16) / 9; const art = play.gift.art!;
  const [uri, setUri] = useState<string | null>(null); const [plain, setPlain] = useState(!canPlay()); const [on, setOn] = useState(false);
  const into = useRef(new Animated.Value(0)).current; const out = useRef(new Animated.Value(1)).current; const [ms, setMs] = useState(0); const end = useRef(onEnd); end.current = onEnd; const [volume] = useState(() => giftSoundVolume(play.gift.coins));
  useEffect(() => { let alive = true; if (!plain) giftFile(art).then((u) => { if (alive) setUri(u); }).catch(() => { if (alive) setPlain(true); }); return () => { alive = false; }; }, [art, plain]);
  useEffect(() => { if (on || plain) return undefined; const t = setTimeout(() => setPlain(true), WAIT_MS); return () => clearTimeout(t); }, [on, plain]);
  const done = useRef(false);
  const leave = useCallback(() => { if (done.current) return; done.current = true; Animated.timing(out, { toValue: 0, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => end.current()); }, [out]);
  useEffect(() => {
    if (!on) return undefined;
    Animated.timing(into, { toValue: 1, duration: THROW_MS, easing: Easing.linear, useNativeDriver: true }).start();
    const t = setTimeout(leave, ms > 2000 ? Math.min(MAX_MS, ms - FADE_MS - 60) : MAX_MS); // fades where it stands, while it still moves
    return () => clearTimeout(t);
  }, [on, ms, into, leave]);
  if (plain) return <GiftStage play={play} seed={seed} speed={1} onEnd={onEnd} />;
  return (
    <View testID="gift-big" pointerEvents="none" style={v.root}>
      <Animated.View style={{ width: W, height: H, opacity: Animated.multiply(out, into.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0, 1, 1] })), transform: thrown(into, W, H, seed % 2 ? -1 : 1) }}>
        {uri && <AlphaVideo uri={uri} volume={volume} onStart={(n) => { setMs(n); setOn(true); }} onEnd={leave} onFail={() => (on ? leave() : setPlain(true))} />}
      </Animated.View>
      <Animated.View style={[v.text, { opacity: Animated.multiply(out, into.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 0, 1] })) }]}>
        <Text numberOfLines={1} style={v.from}>{play.from}{play.to ? `  →  ${play.to}` : ''}</Text>
        <Text numberOfLines={1} style={v.name}>{play.gift.name}{play.qty > 1 ? `  ×${play.qty}` : ''}  <Text style={v.coins}>🪙 {formatCoins(play.gift.coins * play.qty)}</Text></Text>
      </Animated.View>
    </View>
  );
}

const v = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'flex-end', zIndex: 9999, elevation: 9999, overflow: 'hidden' },
  text: { position: 'absolute', bottom: 84, alignItems: 'center', maxWidth: '88%', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 7, backgroundColor: 'rgba(0,0,0,0.5)' },
  from: { color: '#fff', fontSize: 13, fontWeight: '800' },
  name: { color: '#FFE7A3', fontSize: 19, fontWeight: '900' },
  coins: { color: '#FFD700', fontSize: 14 },
});
