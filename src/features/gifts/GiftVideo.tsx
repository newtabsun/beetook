// The biggest gifts: a video with real transparency over the whole width, standing on the bottom of the screen.
// Slow line, old phone or broken file: the same gift plays as a picture (GiftStage) instead of keeping people waiting.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AlphaVideo, canPlay } from '../../../modules/alpha-video';
import { formatCoins } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { giftFile } from './giftFile';
import { giftSoundVolume } from './giftSound';
import { GiftStage } from './GiftStage';

const WAIT_MS = 6000; // for the file and the first picture
const MAX_MS = 14_000; // whatever happens, the next gift gets its turn
export function GiftVideo({ play, seed, onEnd }: { play: GiftPlay; seed: number; onEnd: () => void }) {
  const { width } = useWindowDimensions(); const W = Math.min(width, 430); const H = (W * 16) / 9; const art = play.gift.art!;
  const [uri, setUri] = useState<string | null>(null); const [plain, setPlain] = useState(!canPlay()); const [on, setOn] = useState(false);
  const into = useRef(new Animated.Value(0)).current; const end = useRef(onEnd); end.current = onEnd; const [volume] = useState(() => giftSoundVolume(play.gift.coins));
  useEffect(() => { let alive = true; if (!plain) giftFile(art).then((u) => { if (alive) setUri(u); }).catch(() => { if (alive) setPlain(true); }); return () => { alive = false; }; }, [art, plain]);
  useEffect(() => { if (on || plain) return undefined; const t = setTimeout(() => setPlain(true), WAIT_MS); return () => clearTimeout(t); }, [on, plain]);
  const done = useRef(false);
  const leave = useCallback(() => { if (done.current) return; done.current = true; Animated.timing(into, { toValue: 2, duration: 380, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => end.current()); }, [into]);
  useEffect(() => {
    if (!on) return undefined;
    Animated.timing(into, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const t = setTimeout(leave, MAX_MS); return () => clearTimeout(t);
  }, [on, into, leave]);
  if (plain) return <GiftStage play={play} seed={seed} speed={1} onEnd={onEnd} />;
  return (
    <View testID="gift-big" pointerEvents="none" style={v.root}>
      <Animated.View style={{ width: W, height: H, opacity: into.interpolate({ inputRange: [0, 0.35, 1, 2], outputRange: [0, 1, 1, 0] }), transform: [{ translateY: into.interpolate({ inputRange: [0, 1, 2], outputRange: [H * 0.55, 0, H * 0.35] }) }] }}>
        {uri && <AlphaVideo uri={uri} volume={volume} onStart={() => setOn(true)} onEnd={leave} onFail={() => (on ? leave() : setPlain(true))} />}
      </Animated.View>
      <Animated.View style={[v.text, { opacity: into.interpolate({ inputRange: [0, 0.6, 1, 1.4, 2], outputRange: [0, 0, 1, 0, 0] }) }]}>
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
