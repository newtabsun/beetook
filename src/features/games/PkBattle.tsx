// PK battle: two hosts side by side, each cheered on by his own room. Points come from gifts (1 coin = 1 point, paid to the
// creator exactly like any gift) and from free cheer taps (50 per person). The last 30 s count double. There is no stake and
// no prize: nobody can win or lose coins, so it stays a show and never a bet. Scores are counted by the database only.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../components/Icons';
import { VipAvatar } from '../../components/Vip';
import { isAppActive } from '../../lib/appActive';
import { fetchMiniProfiles, type MiniProfile } from '../../lib/api';
import { PK_RUSH_S, PK_TALK_S, cheerPk, fetchPkStreak, fetchPkSupport, leavePk, inviteToGame, settleGame, useGameSession, type GameSession, type PkSupporter } from '../../lib/games';
import { friendlyError } from '../../lib/errors';
import { notify } from '../../lib/notify';
import { serverNow } from '../../lib/serverClock';
import { formatCoins } from '../../lib/wallet';
import { bgSource } from '../live/liveBackgrounds';
import { LiveVideo, useTileCtl, useVideoOf } from '../live/LiveVideo';

/** Used when the room has no background picture of its own: a battle is never shown on black. */
const PK_BG = 'bg4';
const PINK = '#FF2D6F';
const BLUE = '#2D8CFF';
const SIDE = [PINK, BLUE] as const;
const nameOf = (p?: MiniProfile) => p?.display_name || p?.username || 'Player';
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const secs = (iso: string | null, now: number) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000)) : 0);

type Pop = { id: number; x: number; y: number };
const Heart = memo(function Heart({ p, color, onEnd }: { p: Pop; color: string; onEnd: (id: number) => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(a, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => onEnd(p.id)); }, [a, p.id, onEnd]);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: p.x - 14, top: p.y - 14, opacity: a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.9, 0] }), transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -90] }) }, { scale: a.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1.2, 1] }) }] }}>
      <Icon name="heart" size={28} color={color} fill={color} />
    </Animated.View>
  );
});

function Side({ side, uid, me, p, badge, streak, top, people, onCheer }: {
  side: 0 | 1; uid: string; me: string; p?: MiniProfile; badge: '' | 'WIN' | 'LOSE' | 'DRAW'; streak: number; top: PkSupporter[]; people: Record<string, MiniProfile>; onCheer?: () => void;
}) {
  const track = useVideoOf()(uid);
  const ctl = useTileCtl();
  const info = ctl.info(uid);
  const [pops, setPops] = useState<Pop[]>([]);
  const end = useCallback((id: number) => setPops((l) => l.filter((x) => x.id !== id)), []);
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (badge) { pop.setValue(0); Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true }).start(); } }, [badge, pop]);
  const video = !!track && !info?.camOff;
  return (
    <View style={{ flex: 1 }}>
      <Pressable accessibilityLabel={onCheer ? `Cheer for ${nameOf(p)}` : `${nameOf(p)} seat`} style={[s.tile, badge === 'LOSE' && { opacity: 0.72 }]}
        onPress={(e) => {
          if (!onCheer) { ctl.press(uid); return; }
          const { locationX: x, locationY: y } = e.nativeEvent;
          setPops((l) => [...l.slice(-8), { id: Date.now() + Math.random(), x, y }]); onCheer();
        }}>
        {video ? <LiveVideo track={track} mirror={ctl.mirror(uid)} />
          : p?.avatar_url ? <><Image source={{ uri: p.avatar_url }} style={StyleSheet.absoluteFill} blurRadius={18} /><View pointerEvents="none" style={s.avatar}><VipAvatar userId={uid} uri={p.avatar_url} name={nameOf(p)} size={84} /></View></>
          : <View pointerEvents="none" style={s.avatar}><VipAvatar userId={uid} uri={null} name={nameOf(p)} size={84} /></View>}
        <View style={[s.who, side === 0 ? { left: 6 } : { right: 6 }]}>
          {info?.muted && <Icon name="micOff" size={11} color="#FF6B5E" />}
          <Text style={s.whoT} numberOfLines={1}>{nameOf(p)}</Text>
          {streak > 1 && <Text style={s.streak}>🔥{streak}</Text>}
        </View>
        {!!badge && (
          <Animated.View style={[s.badge, { backgroundColor: badge === 'WIN' ? '#FFB800' : badge === 'LOSE' ? 'rgba(60,60,70,0.95)' : '#7C5CFF', transform: [{ scale: pop }] }]}>
            <Text style={[s.badgeT, badge === 'WIN' && { color: '#000' }]}>{badge === 'WIN' ? '👑 WIN' : badge}</Text>
          </Animated.View>
        )}
        {pops.map((x) => <Heart key={x.id} p={x} color={SIDE[side]} onEnd={end} />)}
      </Pressable>
      <View pointerEvents="none" style={[s.top, side === 1 && { flexDirection: 'row-reverse' }]}>
        {[0, 1, 2].map((i) => {
          const t = top[i];
          return (
            <View key={i} style={[s.topAv, { borderColor: i === 0 && t ? '#FFB800' : SIDE[side] }]}>
              {t ? <VipAvatar userId={t.user_id} uri={people[t.user_id]?.avatar_url} name={nameOf(people[t.user_id])} size={22} /> : <Text style={s.topN}>{i + 1}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

export const PkStage = memo(function PkStage({ game, me, bg, onDone, onForfeitRef, onGift }: {
  game: GameSession; me: string; bg?: string | null; onDone: () => void; onForfeitRef?: { current: (() => void) | null }; onGift?: () => void;
}) {
  const { game: live } = useGameSession(game.id);
  const g = live ?? game;
  const [now, setNow] = useState(serverNow());
  useEffect(() => { const t = setInterval(() => { if (isAppActive()) setNow(serverNow()); }, 250); return () => clearInterval(t); }, []);
  const [people, setPeople] = useState<Record<string, MiniProfile>>({});
  const [support, setSupport] = useState<PkSupporter[]>([]);
  const [streaks, setStreaks] = useState<[number, number]>([0, 0]);
  const player = me === g.host_id || me === g.opponent_id;
  const startsIn = g.status === 'active' ? secs(g.started_at, now) : 0;
  const left = g.status === 'active' ? Math.min(secs(g.ends_at, now), g.duration_s) : 0;
  const running = g.status === 'active' && startsIn === 0 && left > 0;
  const rush = running && left <= PK_RUSH_S;
  const over = g.status === 'finished';

  useEffect(() => { void fetchMiniProfiles([g.host_id, g.opponent_id]).then((m) => setPeople((c) => ({ ...c, ...m }))).catch(() => undefined); }, [g.host_id, g.opponent_id]);
  useEffect(() => { void Promise.all([fetchPkStreak(g.host_id), fetchPkStreak(g.opponent_id)]).then((x) => setStreaks([x[0], x[1]])).catch(() => undefined); }, [g.host_id, g.opponent_id, over]);

  // Supporters: read again a moment after the score moved, at most every 3 s.
  const known = useRef<Record<string, MiniProfile>>({}); known.current = people;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const total = g.host_score + g.opp_score;
  useEffect(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void fetchPkSupport(g.id).then(async (l) => {
        setSupport(l);
        const miss = l.map((x) => x.user_id).filter((u) => !known.current[u]);
        if (miss.length) { const m = await fetchMiniProfiles(miss); setPeople((c) => ({ ...c, ...m })); }
      }).catch(() => undefined);
    }, total ? 3000 : 0);
  }, [g.id, total, over]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const top = useMemo(() => [0, 1].map((sd) => support.filter((x) => x.side === sd).slice(0, 3)), [support]);

  // The end: any phone may ask, the server only acts after the time is over and does it once.
  const settling = useRef(false);
  useEffect(() => {
    if (g.status !== 'active' || left > 0 || settling.current) return undefined;
    settling.current = true;
    const t = setTimeout(() => void settleGame(g.id).catch(() => undefined).finally(() => { settling.current = false; }), 900);
    return () => { clearTimeout(t); settling.current = false; };
  }, [left, g.status, g.id]);
  const talk = over ? Math.max(0, PK_TALK_S - Math.floor((now - Date.parse(g.finished_at ?? g.ends_at ?? '')) / 1000)) : 0;
  useEffect(() => { if (over && talk === 0) onDone(); }, [over, talk, onDone]);
  useEffect(() => {
    if (!onForfeitRef) return undefined;
    onForfeitRef.current = player ? () => void leavePk(g.id).catch(() => undefined) : null;
    return () => { onForfeitRef.current = null; };
  }, [player, g.id, onForfeitRef]);
  // Finish: this phone leaves at once, and the server sends the other side and all viewers back to their own live too.
  const finish = () => { void leavePk(g.id).catch(() => undefined); onDone(); };

  // Free cheers are collected for 2.5 s and sent as one number.
  const taps = useRef<[number, number]>([0, 0]);
  const spent = useRef(false);
  const cheer = (side: 0 | 1) => { if (running && !spent.current) taps.current[side] += 1; else if (spent.current) { spent.current = false; notify('Cheers used up', 'You gave all 50 free points. Send a gift to help more.'); spent.current = true; } };
  useEffect(() => {
    if (player || !running) return undefined;
    const flush = () => {
      for (const sd of [0, 1] as const) {
        const n = taps.current[sd];
        if (!n) continue;
        taps.current[sd] = 0;
        void cheerPk(g.id, sd, n).then((rest) => { if (rest <= 0) spent.current = true; }).catch(() => undefined);
      }
    };
    const t = setInterval(flush, 2500);
    return () => { clearInterval(t); flush(); };
  }, [player, running, g.id]);

  // Score bar: the seam glides on the UI thread.
  const [w, setW] = useState(360);
  const share = total > 0 ? Math.min(0.86, Math.max(0.14, g.host_score / total)) : 0.5;
  const seam = useRef(new Animated.Value(0.5)).current;
  useEffect(() => { Animated.timing(seam, { toValue: share, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [share, seam]);
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!rush) { pulse.setValue(1); return undefined; }
    const l = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1.12, duration: 350, useNativeDriver: true }), Animated.timing(pulse, { toValue: 1, duration: 350, useNativeDriver: true })]));
    l.start();
    return () => l.stop();
  }, [rush, pulse]);

  const badge = (uid: string) => (!over ? '' : !g.winner_id ? 'DRAW' : g.winner_id === uid ? 'WIN' : 'LOSE') as '' | 'WIN' | 'LOSE' | 'DRAW';
  const winnerSide = g.winner_id === g.host_id ? 0 : 1;
  const mvp = over && g.winner_id ? top[winnerSide][0] : undefined;
  const [asked, setAsked] = useState(false);
  const rematch = async () => {
    setAsked(true);
    const mine = me === g.host_id;
    try { await inviteToGame('pk', mine ? g.opponent_id : g.host_id, (mine ? g.host_room : g.opp_room) ?? '', 0, g.duration_s); notify('Rematch sent', 'Waiting for the answer…'); setTimeout(() => setAsked(false), 30_000); } catch (e) { setAsked(false); notify('Rematch', friendlyError(e)); }
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="pk-stage">
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image source={bgSource(bg) ?? bgSource(PK_BG)!} style={{ width: '100%', height: '100%' }} resizeMode="cover" fadeDuration={0} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
      </View>
      <View style={s.stage} pointerEvents="box-none">
        <View style={s.bar} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          <Animated.View style={[s.pink, { width: w, transform: [{ translateX: seam.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] }) }] }]} />
          <Animated.View style={[s.seam, { transform: [{ translateX: seam.interpolate({ inputRange: [0, 1], outputRange: [-14, w - 14] }) }] }]}><Text style={{ fontSize: 18 }}>⚡</Text></Animated.View>
          <Text style={[s.pts, { left: 10 }]}>{formatCoins(g.host_score)}</Text>
          <Text style={[s.pts, { right: 10 }]}>{formatCoins(g.opp_score)}</Text>
        </View>
        <View style={{ flexDirection: 'row' }}>
          <Side side={0} uid={g.host_id} me={me} p={people[g.host_id]} badge={badge(g.host_id)} streak={streaks[0]} top={top[0]} people={people} onCheer={player || !running ? undefined : () => cheer(0)} />
          <Side side={1} uid={g.opponent_id} me={me} p={people[g.opponent_id]} badge={badge(g.opponent_id)} streak={streaks[1]} top={top[1]} people={people} onCheer={player || !running ? undefined : () => cheer(1)} />
          <View pointerEvents="none" style={s.clockBox}>
            <Animated.View style={[s.clock, rush && { backgroundColor: PINK }, { transform: [{ scale: pulse }] }]}>
              <Text style={s.clockT}>{over ? `Talk time ${mmss(talk)}` : startsIn ? 'Get ready' : `PK ${mmss(left)}`}</Text>
            </Animated.View>
            {rush && <View style={s.x2}><Text style={s.x2T}>×2 POINTS</Text></View>}
          </View>
          {(startsIn > 0 || (running && left <= 5)) && <View pointerEvents="none" style={s.big}><Text style={s.bigT}>{startsIn || left}</Text></View>}
        </View>
        <View style={s.foot} pointerEvents="box-none">
          {over ? (
            <>
              <Text style={s.info}>{!g.winner_id ? "It's a draw!" : `${nameOf(people[g.winner_id])} wins${g.result === 'forfeit' ? ' · the other side left' : ''}`}{mvp ? ` · MVP ${nameOf(people[mvp.user_id])} (${formatCoins(mvp.points)})` : ''}</Text>
              {player && (
                <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                  <Pressable disabled={asked} onPress={() => void rematch()} style={[s.btn, { backgroundColor: PINK }, asked && { opacity: 0.5 }]}><Text style={s.btnT}>{asked ? 'Asked…' : 'Rematch'}</Text></Pressable>
                  <Pressable onPress={finish} style={s.btn}><Text style={s.btnT}>Finish</Text></Pressable>
                </View>
              )}
            </>
          ) : player ? <Text style={s.info}>Gifts to you = points · no coins at stake</Text>
            : (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <Text style={[s.info, { flexShrink: 1 }]}>Tap a side to cheer for free</Text>
                {onGift && <Pressable accessibilityLabel="Send a gift for points" onPress={onGift} style={[s.btn, { backgroundColor: PINK, height: 32 }]}><Text style={s.btnT}>🎁 Gift = points</Text></Pressable>}
              </View>
            )}
        </View>
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  stage: { marginTop: 72 },
  bar: { height: 24, backgroundColor: BLUE, overflow: 'hidden', justifyContent: 'center' },
  pink: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: PINK },
  seam: { position: 'absolute', left: 0, width: 28, alignItems: 'center' },
  pts: { position: 'absolute', color: '#fff', fontWeight: '900', fontSize: 13 },
  tile: { width: '100%', aspectRatio: 0.72, backgroundColor: '#1A1426', overflow: 'hidden' },
  avatar: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  who: { position: 'absolute', bottom: 6, maxWidth: '92%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
  whoT: { color: '#fff', fontSize: 11, fontWeight: '800', flexShrink: 1 },
  streak: { color: '#FFB800', fontSize: 11, fontWeight: '900' },
  badge: { position: 'absolute', alignSelf: 'center', top: '38%', borderRadius: 14, paddingHorizontal: 18, paddingVertical: 8 },
  badgeT: { color: '#fff', fontSize: 22, fontWeight: '900' },
  top: { flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  topAv: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  topN: { color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '800' },
  clockBox: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center', gap: 5 },
  clock: { backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 99, paddingHorizontal: 14, paddingVertical: 5 },
  clockT: { color: '#fff', fontWeight: '900', fontSize: 13 },
  x2: { backgroundColor: '#FFB800', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  x2T: { color: '#000', fontWeight: '900', fontSize: 11 },
  big: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 40, alignItems: 'center', justifyContent: 'center' },
  bigT: { color: '#fff', fontSize: 84, fontWeight: '900', textShadowColor: PINK, textShadowRadius: 18 },
  foot: { paddingHorizontal: 12, paddingTop: 2 },
  info: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '800', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  btn: { height: 38, borderRadius: 19, paddingHorizontal: 18, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontWeight: '900', fontSize: 13 },
});
