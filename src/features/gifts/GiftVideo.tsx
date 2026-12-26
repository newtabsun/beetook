// The biggest gifts: a video with real transparency over the whole width, standing on the bottom of the screen.
// The file is already loaded when this starts. It never turns into a still picture: a failed start gets
// a second try, and only a phone that cannot play it at all shows the plain notice who sent what.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AlphaVideo, canPlay } from '../../../modules/alpha-video';
import { formatCoins } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { giftSoundVolume } from './giftSound';
import { curve } from './fxMath';
import { forget } from './giftFetch';
import { GiftComing } from './GiftComing';

const WAIT_MS = 9000; // for the first picture
const hidden = () => typeof document !== 'undefined' && document.hidden; // nothing plays in a tab nobody looks at
const MAX_MS = 14_000; // whatever happens, the next gift gets its turn
const COME_MS = 700; const FADE_MS = 520;
/** Comes from in front of the screen: starts far bigger than the screen and shrinks to its size, standing on the bottom edge.
 *  Never smaller than the screen, so the edges of the video stay out of sight. */
const zoomOut = (p: Animated.Value, H: number) => [{ translateY: H / 2 }, { scale: curve(p, (t) => 1 + 2.4 * (1 - t) ** 3) }, { translateY: -H / 2 }];
export function GiftVideo({ play, uri, onEnd }: { play: GiftPlay; uri: string | null; onEnd: () => void }) {
  const { width } = useWindowDimensions(); const W = Math.min(width, 430); const H = (W * 16) / 9;
  const [tries, setTries] = useState(0); const plain = !uri || !canPlay() || tries > 1; const [on, setOn] = useState(false);
  const into = useRef(new Animated.Value(0)).current; const out = useRef(new Animated.Value(1)).current; const end = useRef(onEnd); end.current = onEnd; const [volume] = useState(() => giftSoundVolume(play.gift.coins));
  useEffect(() => { if (on || plain) return undefined; let ms = 0; const t = setInterval(() => { if (!hidden() && (ms += 500) >= WAIT_MS) { ms = 0; setTries((n) => n + 1); } }, 500); return () => clearInterval(t); }, [on, plain, tries]);
  useEffect(() => { if (!plain) return undefined; if (uri) void forget(play.gift.art!.src).catch(() => undefined); const t = setTimeout(() => end.current(), 3000); return () => clearTimeout(t); }, [plain, uri, play]);
  const done = useRef(false);
  const leave = useCallback(() => { if (done.current) return; done.current = true; Animated.timing(out, { toValue: 0, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => end.current()); }, [out]);
  useEffect(() => {
    if (!on) return undefined;
    Animated.timing(into, { toValue: 1, duration: COME_MS, easing: Easing.linear, useNativeDriver: true }).start();
    const t = setTimeout(leave, MAX_MS);
    return () => clearTimeout(t);
  }, [on, into, leave]);
  if (plain) return <GiftComing play={play} />;
  return (
    <View testID="gift-big" pointerEvents="none" style={v.root}>
      <Animated.View style={{ width: W, height: H, opacity: Animated.multiply(out, into.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] })), transform: zoomOut(into, H) }}>
        {uri && <AlphaVideo key={tries} simple={tries > 0} uri={uri} volume={volume} onStart={() => setOn(true)} onNearEnd={leave /* fades where it stands, while it still moves */} onEnd={leave} onFail={() => (on ? leave() : setTries((n) => n + 1))} />}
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
