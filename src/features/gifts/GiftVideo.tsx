// The biggest gifts: a video with real transparency over the whole width, standing on the bottom of the screen.
// Slow line, old phone or broken file: the same gift plays as a picture (GiftStage) instead of keeping people waiting.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AlphaVideo, canPlay } from '../../../modules/alpha-video';
import { formatCoins } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { giftFile } from './giftFile';
import { giftSoundVolume } from './giftSound';
import { curve } from './fxMath';
import { GiftStage } from './GiftStage';

const WAIT_MS = 6000; // for the file and the first picture
const MAX_MS = 14_000; // whatever happens, the next gift gets its turn
const COME_MS = 700; const FADE_MS = 520;
/** Comes from in front of the screen: starts far bigger than the screen and shrinks to its size, standing on the bottom edge.
 *  Never smaller than the screen, so the edges of the video stay out of sight. */
const zoomOut = (p: Animated.Value, H: number) => [{ translateY: H / 2 }, { scale: curve(p, (t) => 1 + 2.4 * (1 - t) ** 3) }, { translateY: -H / 2 }];
export function GiftVideo({ play, seed, onEnd }: { play: GiftPlay; seed: number; onEnd: () => void }) {
  const { width } = useWindowDimensions(); const W = Math.min(width, 430); const H = (W * 16) / 9; const art = play.gift.art!;
  const [uri, setUri] = useState<string | null>(null); const [plain, setPlain] = useState(!canPlay()); const [on, setOn] = useState(false);
  const into = useRef(new Animated.Value(0)).current; const out = useRef(new Animated.Value(1)).current; const end = useRef(onEnd); end.current = onEnd; const [volume] = useState(() => giftSoundVolume(play.gift.coins));
  useEffect(() => { let alive = true; if (!plain) giftFile(art).then((u) => { if (alive) setUri(u); }).catch(() => { if (alive) setPlain(true); }); return () => { alive = false; }; }, [art, plain]);
  useEffect(() => { if (on || plain) return undefined; const t = setTimeout(() => setPlain(true), WAIT_MS); return () => clearTimeout(t); }, [on, plain]);
  const done = useRef(false);
  const leave = useCallback(() => { if (done.current) return; done.current = true; Animated.timing(out, { toValue: 0, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => end.current()); }, [out]);
  useEffect(() => {
    if (!on) return undefined;
    Animated.timing(into, { toValue: 1, duration: COME_MS, easing: Easing.linear, useNativeDriver: true }).start();
    const t = setTimeout(leave, MAX_MS);
    return () => clearTimeout(t);
  }, [on, into, leave]);
  if (plain) return <GiftStage play={play} seed={seed} speed={1} onEnd={onEnd} />;
  return (
    <View testID="gift-big" pointerEvents="none" style={v.root}>
      <Animated.View style={{ width: W, height: H, opacity: Animated.multiply(out, into.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] })), transform: zoomOut(into, H) }}>
        {uri && <AlphaVideo uri={uri} volume={volume} onStart={() => setOn(true)} onNearEnd={leave /* fades where it stands, while it still moves */} onEnd={leave} onFail={() => (on ? leave() : setPlain(true))} />}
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
