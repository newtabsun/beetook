// From tier 3 up: the gift in the middle of the screen with its own movement, light and particles.
// It sits below the middle so faces stay visible, and touches go through to the live.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from '../../components/CachedImage';
import { GiftEmblem } from '../../components/GiftEmblem';
import { formatCoins, giftPicture } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { curve, smooth, span, turn } from './fxMath';
import { fxOf, STAGE } from './motions';
import { playGiftSound } from './giftSound';
import { Particles, SPRITE } from './Particles';

/** The big picture is shown when it arrives in time; on a slow line the small one, which is usually already there, plays instead. */
const WAIT_MS = 1200;
export function GiftStage({ play, seed, speed, onEnd }: { play: GiftPlay; seed: number; speed: number; onEnd: () => void }) {
  const { width, height } = useWindowDimensions(); const { art, tier } = play.gift; const st = STAGE[fxOf(play.gift)] ?? STAGE.pop;
  const W = Math.min(width, 430) * (art ? Math.min(0.8, 0.76 / (art.r ?? 1)) : 0.4 + tier * 0.05); const H = W * (art?.r ?? 1); const ms = st.ms * (1 + 0.15 * Math.max(0, tier - 3)) * speed;
  const [ready, setReady] = useState(!art); const [small, setSmall] = useState(!art);
  const p = useRef(new Animated.Value(0)).current; const end = useRef(onEnd); end.current = onEnd;
  useEffect(() => { if (ready) return undefined; const w = setTimeout(() => { setSmall(true); setReady(true); }, WAIT_MS); return () => clearTimeout(w); }, [ready]);
  useEffect(() => {
    if (!ready) return undefined;
    const a = Animated.timing(p, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true });
    a.start(({ finished }) => { if (finished) end.current(); });
    const hush = playGiftSound(st.snd, play.gift.coins);
    return () => { a.stop(); hush(); };
  }, [ready, p, ms, st, play.gift.coins]);
  const move = useMemo(() => st.move(p, W, H), [st, p, W, H]);
  const fade = useMemo(() => curve(p, st.fade), [p, st]); const R = W * (art ? 1.7 : 2.3);
  const [rx, ry, rw, rdeg] = art?.ribbon ?? [0, 0, 0, 0];
  return (
    <View testID="gift-stage" pointerEvents="none" style={g.root}>
      {tier >= 4 && <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#05030C', opacity: Animated.multiply(fade, tier === 5 ? 0.6 : 0.4) }]} />}
      <View style={{ position: 'absolute', top: height * 0.6 - H / 2, width: W, height: H }}>
        <Animated.Image source={SPRITE.glow} style={{ position: 'absolute', left: (W - R) / 2, top: (H - R) / 2, width: R, height: R, tintColor: art?.glow ?? st.glow, opacity: Animated.multiply(fade, 0.62), transform: [{ scale: curve(p, (x) => 0.5 + 0.5 * smooth(span(x, 0.04, 0.2)) + 0.05 * Math.sin(x * 20), 50) }] }} />
        {st.rays && <Animated.Image source={SPRITE.rays} style={{ position: 'absolute', left: (W - R) / 2, top: (H - R) / 2, width: R, height: R, tintColor: st.rays, opacity: curve(p, (x) => 0.75 * smooth(span(x, 0.1, 0.16)) * (1 - smooth(span(x, 0.84, 0.94)))), transform: [{ rotate: turn(p, (x) => x * 70, 2) }] }} />}
        {st.ringAt !== undefined && <Animated.View style={[g.ring, { left: W / 2 - 80, top: H / 2 - 80, borderColor: art?.glow ?? st.glow, opacity: curve(p, (x) => (x < st.ringAt! ? 0 : 1 - span(x, st.ringAt!, st.ringAt! + 0.22)), 60), transform: [{ scale: curve(p, (x) => 0.6 + 3 * (1 - (1 - span(x, st.ringAt!, st.ringAt! + 0.22)) ** 2), 60) }] }]} />}
        <Animated.View style={{ width: W, height: H, opacity: ready ? fade : 0, transform: move as never }}>
          {small ? <View style={g.mid}><GiftEmblem gift={play.gift} size={H} wide={W / H} /></View>
            : art && <Image source={{ uri: giftPicture(art, 'l') }} resizeMode="contain" onLoad={() => setReady(true)} onError={() => { setSmall(true); setReady(true); }} style={{ width: W, height: H }} />}
          {art?.ribbon && !small && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} allowFontScaling={false} style={[g.ribbon, { left: (rx - rw / 2) * W, width: rw * W, top: ry * H - 10, transform: [{ rotate: `${rdeg}deg` }] }]}>{play.from}</Text>}
        </Animated.View>
        {st.swarms.map((s, i) => <Particles key={i} p={p} swarm={s} w={W} h={H} seed={seed + i} />)}
      </View>
      <Animated.View style={[g.text, { top: height * 0.6 + H / 2 + 14, opacity: curve(p, (x) => smooth(span(x, 0.16, 0.24)) * (1 - smooth(span(x, 0.84, 0.92)))), transform: [{ translateY: curve(p, (x) => 14 * (1 - smooth(span(x, 0.16, 0.26)))) }] }]}>
        <Text numberOfLines={1} style={g.from}>{play.from}{play.to ? `  →  ${play.to}` : ''}</Text>
        <Text style={g.name}>{play.gift.name}{play.qty > 1 ? `  ×${play.qty}` : ''}</Text>
        <Text style={g.coins}>🪙 {formatCoins(play.gift.coins * play.qty)}</Text>
      </Animated.View>
    </View>
  );
}

const g = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, alignItems: 'center', zIndex: 9999, elevation: 9999, overflow: 'hidden' },
  mid: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 3 },
  ribbon: { position: 'absolute', height: 20, lineHeight: 20, textAlign: 'center', color: '#fff', fontSize: 15, fontWeight: '900', textShadowColor: 'rgba(60,20,0,0.9)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  text: { position: 'absolute', alignItems: 'center', paddingHorizontal: 24, gap: 1 },
  from: { color: '#fff', fontSize: 14, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 6 },
  name: { color: '#FFE7A3', fontSize: 24, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 8 },
  coins: { color: '#FFD700', fontSize: 14, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 6 },
});
