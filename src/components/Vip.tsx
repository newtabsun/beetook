// VIP RGB ring + badge — mirrors web UserAvatar `.vip-ring` (conic RGB, 2.4s spin) and VipExtras VipBadge.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Circle, Rect } from 'react-native-svg';
import { supabase } from '../lib/supabase';
import { Icon } from './Icons';

const RGB = ['#ff0040', '#ff8a00', '#ffe600', '#00ff6a', '#00c8ff', '#7a00ff', '#ff00c8', '#ff0040'];

// ---- VIP status cache (server-owned: wallets.vip_expires_at via RPC vip_ids) ----
const cache = new Map<string, boolean>();
const subs = new Set<() => void>();
let queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  const ids = [...queue];
  queue = new Set();
  if (!ids.length) return;
  const { data, error } = await supabase.rpc('app_9e1318caf6_vip_ids', { p_ids: ids });
  if (error) return;
  const vip = new Set((data as string[] | null) ?? []);
  ids.forEach((id) => cache.set(id, vip.has(id)));
  subs.forEach((f) => f());
}

export function refreshVip(id?: string | null) {
  if (!id) return;
  cache.delete(id);
  queue.add(id);
  if (!timer) timer = setTimeout(() => void flush(), 30);
}

export function useIsVip(id?: string | null): boolean {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    subs.add(f);
    if (id && !cache.has(id)) { queue.add(id); if (!timer) timer = setTimeout(() => void flush(), 30); }
    return () => { subs.delete(f); };
  }, [id]);
  return !!id && cache.get(id) === true;
}

function Ring({ size }: { size: number }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const r = size / 2;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ rotate }], shadowColor: '#fff', shadowOpacity: 0.35, shadowRadius: 8 }]}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id="vipg" x1="0" y1="0" x2="1" y2="1">
            {RGB.map((c, i) => <Stop key={i} offset={i / (RGB.length - 1)} stopColor={c} />)}
          </LinearGradient>
        </Defs>
        <Circle cx={r} cy={r} r={r} fill="url(#vipg)" />
      </Svg>
    </Animated.View>
  );
}

/** Avatar with web-identical VIP ring (padding = max(2, size/20)). */
export function VipAvatar({ userId, uri, name, size, color = '#FFA500', vip }: { userId?: string | null; uri?: string | null; name?: string | null; size: number; color?: string; vip?: boolean }) {
  const fetched = useIsVip(vip === undefined ? userId : null);
  const on = vip ?? fetched;
  const pad = on ? Math.max(2, Math.round(size / 20)) : 0;
  const inner = size - pad * 2;
  const letter = (name ?? '').replace(/<[^>]+>/g, '').trim().charAt(0).toUpperCase() || '?';
  return (
    <View testID={on ? 'vip-ring' : undefined} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {on && <Ring size={size} />}
      <View style={{ width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: uri ? '#0A0A0B' : color }}>
        {uri ? <Image source={{ uri }} style={{ width: inner, height: inner }} /> : <Text style={{ color: '#000', fontWeight: '800', fontSize: Math.max(10, inner * 0.4) }}>{letter}</Text>}
      </View>
    </View>
  );
}

/** Gold gradient pill "👑 VIP" — same as web VipBadge. */
export function VipBadge(): ReactNode {
  return (
    <View testID="vip-badge" style={b.wrap}>
      <Svg style={StyleSheet.absoluteFill}>
        <Defs><LinearGradient id="vipb" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#FFD700" /><Stop offset="1" stopColor="#FF8A00" /></LinearGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#vipb)" />
      </Svg>
      <Icon name="crown" size={12} color="#000" />
      <Text style={b.t}>VIP</Text>
    </View>
  );
}

const b = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: '#FFC400', overflow: 'hidden', alignSelf: 'center',
    shadowColor: '#FFBE00', shadowOpacity: 0.5, shadowRadius: 10 },
  t: { color: '#000', fontSize: 10, fontWeight: '800' },
});
