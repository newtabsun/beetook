// Small gifts: a banner slides in from the left and leaves by itself. It covers nothing important and counts up (×2, ×3 …)
// while the same person keeps sending the same gift.
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GiftEmblem } from '../../components/GiftEmblem';
import { TIERS } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';
import { fxOf, LANE, LANE_LOOP } from './motions';
import { Particles } from './Particles';

const PIC = 74;
export function GiftLane({ play, count, slot, seed, leaving, onGone }: { play: GiftPlay; count: number; slot: number; seed: number; leaving: boolean; onGone: () => void }) {
  const into = useRef(new Animated.Value(0)).current; const loop = useRef(new Animated.Value(0)).current; const hit = useRef(new Animated.Value(0)).current; const lift = useRef(new Animated.Value(slot)).current;
  const { move, swarm } = LANE[fxOf(play.gift)] ?? LANE.pop; const t = TIERS[play.gift.tier]; const r = play.gift.art?.r ?? 1; const pw = r < 0.85 ? 104 : PIC; // word pictures are wide
  const gone = useRef(onGone); gone.current = onGone;
  useEffect(() => {
    Animated.spring(into, { toValue: 1, stiffness: 170, damping: 17, mass: 0.9, useNativeDriver: true }).start();
    const l = Animated.loop(Animated.timing(loop, { toValue: 1, duration: LANE_LOOP, easing: Easing.linear, useNativeDriver: true })); l.start();
    return () => l.stop();
  }, [into, loop]);
  useEffect(() => { hit.setValue(0); Animated.spring(hit, { toValue: 1, stiffness: 320, damping: 13, mass: 0.7, useNativeDriver: true }).start(); }, [count, hit]);
  useEffect(() => { Animated.timing(lift, { toValue: slot, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [slot, lift]);
  useEffect(() => { if (leaving) Animated.timing(into, { toValue: 2, duration: 280, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => gone.current()); }, [leaving, into]);
  return (
    <Animated.View testID="gift-lane" pointerEvents="none" style={[l.row, { opacity: into.interpolate({ inputRange: [0, 0.4, 1, 2], outputRange: [0, 1, 1, 0] }),
      transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -72] }) }, { translateX: into.interpolate({ inputRange: [0, 1, 2], outputRange: [-280, 0, -60] }) }] }]}>
      <View style={l.pill}>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs><LinearGradient id={`ln${seed}`} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={t.c2} stopOpacity="0.92" /><Stop offset="0.55" stopColor={t.dark} stopOpacity="0.72" /><Stop offset="1" stopColor={t.dark} stopOpacity="0" /></LinearGradient></Defs>
          <Rect x="0" y="0" width="100%" height="100%" rx="24" fill={`url(#ln${seed})`} />
        </Svg>
        <Text numberOfLines={1} style={l.from}>{play.from}</Text>
        <Text numberOfLines={1} style={l.name}>sent {play.gift.name}</Text>
      </View>
      <View style={[l.pic, { width: pw }]}>
        <Animated.View style={{ width: pw, height: PIC, transform: [{ scale: hit.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }] }}>
          <Animated.View style={{ transform: move(loop, PIC) as never }}><View style={[l.mid, { width: pw }]}><GiftEmblem gift={play.gift} size={play.gift.art ? PIC : 60} wide={play.gift.art ? pw / PIC : 1} /></View></Animated.View>
        </Animated.View>
        {swarm && <View style={StyleSheet.absoluteFill}><Particles p={loop} swarm={swarm} w={pw} h={PIC} seed={seed} /></View>}
      </View>
      <Animated.Text testID="gift-count" allowFontScaling={false} style={[l.count, { color: t.c1, transform: [{ scale: hit.interpolate({ inputRange: [0, 1], outputRange: [count > 1 ? 2.1 : 0.6, 1] }) }, { rotate: '-5deg' }] }]}>×{count}</Animated.Text>
    </Animated.View>
  );
}

const l = StyleSheet.create({
  row: { position: 'absolute', left: 10, bottom: 0, flexDirection: 'row', alignItems: 'center', height: 66 },
  pill: { width: 192, height: 48, borderRadius: 24, justifyContent: 'center', paddingLeft: 16, paddingRight: 62, overflow: 'hidden' },
  from: { color: '#fff', fontSize: 13, fontWeight: '900' },
  name: { color: 'rgba(255,255,255,0.88)', fontSize: 11, fontWeight: '700' },
  pic: { height: PIC, marginLeft: -64, marginTop: -14 },
  mid: { height: PIC, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 26, fontWeight: '900', fontStyle: 'italic', marginLeft: 6, paddingRight: 6, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 2 } },
});
