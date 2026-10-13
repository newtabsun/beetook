// Live game UI: host invite sheet, global incoming-invite modal, VS card + duel stage, support and results.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { GAME_SVG } from '../../assets/liveGames';
import { VipAvatar } from '../../components/Vip';
import { AppModal } from '../../components/AppModal';
import { Icon } from '../../components/Icons';
import { notify } from '../../lib/notify';
import { friendlyError } from '../../lib/errors';
import { formatCoins, useWallet } from '../../lib/wallet';
import { createLiveRoom, fetchMiniProfiles, myId, type MiniProfile } from '../../lib/api';
import { openLive } from '../../lib/presence';
import {
  GAME_TABLE, cancelInvite, fetchIncomingInvites, findOpponents, forfeitGame, gameName, getHostingRoom, inviteToGame, pushScore,
  respondInvite, settleGame, supportSide, useGameSession, type Candidate, type GameSession,
} from '../../lib/games';
import { subscribeTables } from '../../lib/api';
import { colors } from '../../theme';

const OR = colors.primary;
const BLUE = '#06b6d4';
const AMBER = '#f59e0b';
const STAKES = [500, 1000, 2000, 5000, 10000];
const DURATIONS = [1, 3, 5, 10, 15, 30];
const nameOf = (p?: MiniProfile | null) => p?.display_name || p?.username || 'Player';
const secsLeft = (iso?: string | null, now = Date.now()) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000)) : 0);
const mins = (t: number) => `${Math.round(t / 60)} min`;
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;

function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// ---------------- Host: invite sheet ----------------
export function GameInviteSheet({ game, roomId, me, onClose }: { game: string; roomId: string; me: string; onClose: () => void }) {
  const { coins } = useWallet();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Candidate[] | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<Candidate | null>(null);
  const [stake, setStake] = useState(500);
  const [custom, setCustom] = useState('');
  const [dur, setDur] = useState(1);
  const [customDur, setCustomDur] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const { game: pending } = useGameSession(sent);
  const now = useNow(500);

  useEffect(() => {
    let alive = true; setList(null);
    const t = setTimeout(() => {
      findOpponents(me, q).then((r) => { if (alive) { setList(r); setErr(''); } }).catch((e) => { if (alive) { setList([]); setErr(friendlyError(e)); } });
    }, q ? 350 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [q, me]);

  const amount = custom ? Math.max(0, Math.floor(Number(custom) || 0)) : stake;
  const minutes = customDur ? Math.floor(Number(customDur) || 0) : dur;
  const badDur = minutes < 1 || minutes > 60;
  const low = amount < 500;
  const short = coins !== null && amount > coins;
  const send = async () => {
    if (!pick) return;
    setBusy(true);
    try { setSent(await inviteToGame(game, pick.id, roomId, amount, minutes * 60)); } catch (e) { notify('Invite failed', friendlyError(e)); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!pending) return;
    if (pending.status === 'active') { notify('Game on!', `${nameOf(pick)} accepted. Good luck!`); onClose(); }
    else if (pending.status === 'declined' || pending.status === 'expired' || pending.status === 'cancelled') {
      notify(pending.status === 'declined' ? 'Invite declined' : pending.status === 'expired' ? 'No answer in time' : 'Invite cancelled');
      setSent(null);
    }
  }, [pending?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = pending?.status === 'pending' ? secsLeft(pending.expires_at, now) : 0;
  useEffect(() => { if (sent && pending?.status === 'pending' && left === 0) void settleGame(sent).catch(() => undefined); }, [left, sent, pending?.status]);

  return (
    <AppModal onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} />
      <View style={st.sheet}>
        <View style={st.sheetHead}>
          <SvgXml xml={GAME_SVG[game]} width={36} height={36} />
          <View style={{ flex: 1 }}><Text style={st.h}>{gameName(game)}</Text><Text style={st.sub}>Challenge a player · winner takes the pot</Text></View>
          <Pressable accessibilityLabel="Close" onPress={onClose} style={st.iconBtn}><Icon name="x" size={16} /></Pressable>
        </View>

        {sent ? (
          <View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
            <VipAvatar userId={pick?.id} uri={pick?.avatar_url} name={nameOf(pick)} size={72} />
            <Text style={st.h}>Waiting for {nameOf(pick)}…</Text>
            <Text style={st.sub}>Stake 🪙 {formatCoins(amount)} each · {minutes} min</Text>
            <View style={st.ring}><Text style={st.ringT}>{left || '…'}</Text></View>
            <Pressable onPress={() => { void cancelInvite(sent).catch(() => undefined); setSent(null); }} style={[st.btn, st.btnGhost]}><Text style={st.btnT}>Cancel invite</Text></Pressable>
          </View>
        ) : (
          <>
            <View style={st.search}>
              <Icon name="search" size={14} color="rgba(255,255,255,0.5)" />
              <TextInput value={q} onChangeText={setQ} placeholder="Search username, name or ID" placeholderTextColor="rgba(255,255,255,0.4)" style={st.searchIn} autoCapitalize="none" />
            </View>
            <Text style={st.label}>{q ? 'Results' : 'Friends'} · only online or live players can be invited</Text>
            <ScrollView style={{ maxHeight: 230 }} keyboardShouldPersistTaps="handled">
              {list === null && <ActivityIndicator color={OR} style={{ marginVertical: 20 }} />}
              {list !== null && !list.length && <Text style={[st.sub, { textAlign: 'center', paddingVertical: 20 }]}>{err || (q ? 'No players found' : 'No friends yet — search by username or ID')}</Text>}
              {list?.map((c) => {
                const ok = c.online || c.live; const on = pick?.id === c.id;
                return (
                  <Pressable key={c.id} disabled={!ok} onPress={() => setPick(c)} style={[st.row, on && st.rowOn, !ok && { opacity: 0.4 }]}>
                    <VipAvatar userId={c.id} uri={c.avatar_url} name={nameOf(c)} size={40} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={st.name} numberOfLines={1}>{nameOf(c)}</Text>
                        {c.friend && <View style={[st.badge, { backgroundColor: 'rgba(255,165,0,0.2)' }]}><Text style={[st.badgeT, { color: OR }]}>FRIEND</Text></View>}
                      </View>
                      <Text style={st.sub} numberOfLines={1}>@{c.username ?? 'user'}{c.public_id ? ` · ID ${c.public_id}` : ''}</Text>
                    </View>
                    {c.live ? <View style={[st.badge, { backgroundColor: '#FF2D55' }]}><Text style={st.badgeT}>LIVE</Text></View>
                      : c.online ? <View style={[st.badge, { backgroundColor: '#16a34a' }]}><Text style={st.badgeT}>ONLINE</Text></View>
                      : <Text style={st.sub}>offline</Text>}
                    {on && <Icon name="check" size={16} color={OR} />}
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={st.label}>Stake per player · balance 🪙 {coins === null ? '…' : formatCoins(coins)}</Text>
            <View style={st.chips}>
              {STAKES.map((v) => <Pressable key={v} onPress={() => { setStake(v); setCustom(''); }} style={[st.chip, !custom && stake === v && st.chipOn]}><Text style={[st.chipT, !custom && stake === v && { color: '#000' }]}>{formatCoins(v)}</Text></Pressable>)}
              <TextInput value={custom} onChangeText={(t) => setCustom(t.replace(/\D/g, '').slice(0, 7))} placeholder="Custom ≥500" keyboardType="number-pad" placeholderTextColor="rgba(255,255,255,0.4)" style={[st.chip, st.chipIn, !!custom && st.chipOn]} />
            </View>
            <Text style={st.label}>Duration</Text>
            <View style={st.chips}>{DURATIONS.map((d) => <Pressable key={d} onPress={() => { setDur(d); setCustomDur(''); }} style={[st.chip, !customDur && dur === d && st.chipOn]}><Text style={[st.chipT, !customDur && dur === d && { color: '#000' }]}>{d} min</Text></Pressable>)}
              <TextInput value={customDur} onChangeText={(t) => setCustomDur(t.replace(/\D/g, '').slice(0, 2))} placeholder="1–60 min" keyboardType="number-pad" placeholderTextColor="rgba(255,255,255,0.4)" style={[st.chip, st.chipIn, !!customDur && st.chipOn]} /></View>
            {low && <Text style={st.warn}>Minimum stake is 500 coins</Text>}
            {badDur && <Text style={st.warn}>Duration must be 1 to 60 minutes</Text>}
            {short && <Text style={st.warn}>Not enough coins for this stake</Text>}
            <Pressable disabled={!pick || short || low || badDur || busy} onPress={send} style={[st.btn, { backgroundColor: OR, marginTop: 12, opacity: !pick || short || low || badDur || busy ? 0.4 : 1 }]}>
              {busy ? <ActivityIndicator color="#000" /> : <Text style={[st.btnT, { color: '#000' }]}>{pick ? `Challenge ${nameOf(pick)} · 🪙 ${formatCoins(amount)}` : 'Pick a player'}</Text>}
            </Pressable>
          </>
        )}
      </View>
    </AppModal>
  );
}

// ---------------- Everyone: incoming invite (mounted globally) ----------------
export function IncomingGameInvites({ userId }: { userId: string | null }) {
  const [inv, setInv] = useState<GameSession | null>(null);
  const [host, setHost] = useState<MiniProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const handled = useRef(new Set<string>());
  const now = useNow(500);
  const check = useCallback(async () => {
    if (!userId) return;
    const list = await fetchIncomingInvites(userId).catch(() => []);
    const next = list.find((x) => !handled.current.has(x.id)) ?? null;
    setInv((cur) => (cur && list.some((x) => x.id === cur.id) ? cur : next));
  }, [userId]);
  useEffect(() => {
    if (!userId) return;
    void check();
    const off = subscribeTables(`invites-${userId}`, [{ table: GAME_TABLE, filter: `opponent_id=eq.${userId}` }], () => void check());
    const t = setInterval(check, 5000);
    return () => { off(); clearInterval(t); };
  }, [userId, check]);
  useEffect(() => { if (inv) void fetchMiniProfiles([inv.host_id]).then((m) => setHost(m[inv.host_id] ?? null)); }, [inv?.host_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = inv ? secsLeft(inv.expires_at, now) : 0;
  useEffect(() => { if (inv && left === 0) { handled.current.add(inv.id); setInv(null); } }, [left, inv]);
  if (!inv) return null;
  const hosting = getHostingRoom();
  const close = () => { handled.current.add(inv.id); setInv(null); };
  const answer = async (accept: boolean) => {
    setBusy(true);
    try {
      if (!accept) { await respondInvite(inv.id, false, null); close(); return; }
      let room = hosting;
      let created = null;
      if (!room) { created = await createLiveRoom(`${gameName(inv.game)} battle`, 'Gaming'); room = created.id; }
      const r = await respondInvite(inv.id, true, room);
      close();
      if (r.status !== 'active') return notify('Game unavailable', `This invite is ${r.status}.`);
      if (created) openLive(created);
    } catch (e) { notify('Could not join game', friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <AppModal onRequestClose={() => void answer(false)} animationType="fade">
      <View style={st.center}>
        <View style={st.invite}>
          <View style={st.inviteGlow} />
          <SvgXml xml={GAME_SVG[inv.game]} width={56} height={56} />
          <Text style={[st.h, { fontSize: 18, marginTop: 8 }]}>{gameName(inv.game)} challenge!</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
            <VipAvatar userId={inv.host_id} uri={host?.avatar_url} name={nameOf(host)} size={44} />
            <View><Text style={st.name}>{nameOf(host)}</Text><Text style={st.sub}>@{host?.username ?? 'user'} invites you to play live</Text></View>
          </View>
          <View style={st.stakeBox}><Text style={st.stakeT}>🪙 {formatCoins(inv.stake)}</Text><Text style={st.sub}>stake each · winner gets 🪙 {formatCoins(inv.stake * 2)} · {mins(inv.duration_s)}</Text></View>
          <View style={st.bar}><View style={[st.barFill, { width: `${(left / 30) * 100}%` }]} /></View>
          <Text style={st.sub}>{left}s to answer</Text>
          <Pressable disabled={busy} onPress={() => void answer(true)} style={[st.btn, { backgroundColor: OR, alignSelf: 'stretch', marginTop: 14 }]}>
            {busy ? <ActivityIndicator color="#000" /> : <Text style={[st.btnT, { color: '#000' }]}>{hosting ? 'Accept this game' : 'Accept & Go Live'}</Text>}
          </Pressable>
          <Pressable disabled={busy} onPress={() => void answer(false)} style={[st.btn, st.btnGhost, { alignSelf: 'stretch', marginTop: 8 }]}><Text style={st.btnT}>Decline</Text></Pressable>
        </View>
      </View>
    </AppModal>
  );
}

// ---------------- In-room game stage ----------------
export function LiveGameStage({ game, me, onDone, onForfeitRef }: { game: GameSession; me: string; onDone: () => void; onForfeitRef?: { current: (() => void) | null } }) {
  const [people, setPeople] = useState<Record<string, MiniProfile>>({});
  const { refresh: refreshWallet, coins } = useWallet();
  const now = useNow(200);
  const side: 0 | 1 | null = me === game.host_id ? 0 : me === game.opponent_id ? 1 : null;
  useEffect(() => { void fetchMiniProfiles([game.host_id, game.opponent_id]).then(setPeople); }, [game.host_id, game.opponent_id]);

  const startsIn = secsLeft(game.started_at, now);
  const left = secsLeft(game.ends_at, now);
  const running = game.status === 'active' && startsIn === 0 && left > 0;

  // settlement: any client may trigger; the server only acts after ends_at and pays exactly once
  const settling = useRef(false);
  useEffect(() => {
    if (game.status !== 'active' || left > 0 || settling.current) return;
    settling.current = true;
    const t = setTimeout(() => void settleGame(game.id).catch(() => undefined).finally(() => { settling.current = false; }), 1200);
    return () => clearTimeout(t);
  }, [left, game.status, game.id]);
  useEffect(() => { if (game.status === 'finished') { void refreshWallet(); const t = setTimeout(onDone, 9000); return () => clearTimeout(t); } }, [game.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!onForfeitRef) return;
    onForfeitRef.current = side !== null && game.status === 'active' ? () => void forfeitGame(game.id).catch(() => undefined) : null;
    return () => { onForfeitRef.current = null; };
  }, [side, game.status, game.id, onForfeitRef]);

  // local player's own distance; opponent comes from the server
  const mine = useRef({ score: side === 0 ? game.host_score : side === 1 ? game.opp_score : 0, speed: 0, pushed: 0 });
  const [, force] = useState(0);
  useEffect(() => {
    if (side === null || !running) return;
    let raf = 0; let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min((t - last) / 1000, 0.1); last = t;
      const m = mine.current; m.speed = Math.max(0, m.speed - 22 * dt); m.score += m.speed * dt;
      force((n) => (n + 1) % 1e6); raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const p = setInterval(() => { const m = mine.current; if (m.score - m.pushed > 0.5) { m.pushed = m.score; void pushScore(game.id, m.score).catch(() => undefined); } }, 800);
    return () => { cancelAnimationFrame(raf); clearInterval(p); const m = mine.current; void pushScore(game.id, m.score).catch(() => undefined); };
  }, [side, running, game.id]);
  const gas = () => { const m = mine.current; m.speed = Math.min(60, m.speed + 9); };

  const hs = side === 0 ? Math.max(mine.current.score, game.host_score) : game.host_score;
  const os = side === 1 ? Math.max(mine.current.score, game.opp_score) : game.opp_score;
  const h = people[game.host_id]; const o = people[game.opponent_id];

  const [back, setBack] = useState<0 | 1 | null>(null);
  const support = async (sd: 0 | 1, amt: number) => {
    try { await supportSide(game.id, sd, amt); setBack(sd); void refreshWallet(); notify('Support sent', `🪙 ${amt} to ${nameOf(sd === 0 ? h : o)}`); } catch (e) { notify('Support failed', friendlyError(e)); }
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <VsCard game={game} h={h} o={o} hs={hs} os={os} left={game.status === 'active' ? (startsIn ? game.duration_s : left) : 0} />
      <View style={st.arena} pointerEvents="box-none">
        <RaceTrack hs={hs} os={os} running={running} hName={nameOf(h)} oName={nameOf(o)} />
        {startsIn > 0 && game.status === 'active' && <Countdown n={startsIn} />}
        {side !== null && running && (
          <Pressable accessibilityLabel="Gas" onPressIn={gas} style={({ pressed }) => [st.gas, { backgroundColor: side === 0 ? BLUE : AMBER }, pressed && { transform: [{ scale: 0.92 }] }]}>
            <Text style={st.gasT}>GAS</Text><Text style={st.gasS}>tap fast!</Text>
          </Pressable>
        )}
        {side === null && game.status === 'active' && (
          <View style={st.supportRow}>
            {([0, 1] as const).map((sd) => (
              <Pressable key={sd} onPress={() => void support(sd, 10)} onLongPress={() => void support(sd, 100)}
                style={[st.support, { borderColor: sd === 0 ? BLUE : AMBER }, back === sd && { backgroundColor: sd === 0 ? 'rgba(6,182,212,0.35)' : 'rgba(245,158,11,0.35)' }]}>
                <Text style={st.supportT}>📣 Back {nameOf(sd === 0 ? h : o)}</Text><Text style={st.sub}>tap 🪙10 · hold 🪙100</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      {game.status === 'finished' && <ResultOverlay game={game} h={h} o={o} me={me} coins={coins} onClose={onDone} />}
    </View>
  );
}

function VsCard({ game, h, o, hs, os, left }: { game: GameSession; h?: MiniProfile; o?: MiniProfile; hs: number; os: number; left: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => { const a = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }), Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true })])); a.start(); return () => a.stop(); }, [pulse]);
  const total = game.host_support + game.opp_support;
  const share = total ? game.host_support / total : 0.5;
  const P = ({ p, score, color, sup, right }: { p?: MiniProfile; score: number; color: string; sup: number; right?: boolean }) => (
    <View style={[st.vsSide, right && { flexDirection: 'row-reverse' }]}>
      <View style={[st.vsAv, { borderColor: color }]}><VipAvatar userId={p?.id} uri={p?.avatar_url} name={nameOf(p)} size={38} status={false} liveBadge={false} /></View>
      <View style={{ flexShrink: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
        <Text style={st.vsName} numberOfLines={1}>{nameOf(p)}</Text>
        <Text style={[st.vsScore, { color }]}>{Math.floor(score)} m</Text>
        <Text style={st.vsSup}>📣 {formatCoins(sup)}</Text>
      </View>
    </View>
  );
  return (
    <View style={st.vs} testID="vs-card">
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <P p={h} score={hs} color={BLUE} sup={game.host_support} />
        <View style={{ alignItems: 'center', width: 64 }}>
          <Animated.Text style={[st.vsMark, { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }]}>VS</Animated.Text>
          <Text style={st.vsTime}>{mmss(left)}</Text>
          <Text style={st.vsPot}>🪙 {formatCoins(game.stake * 2)}</Text>
        </View>
        <P p={o} score={os} color={AMBER} sup={game.opp_support} right />
      </View>
      <View style={st.supBar}><View style={{ flex: share, backgroundColor: BLUE }} /><View style={{ flex: 1 - share, backgroundColor: AMBER }} /></View>
    </View>
  );
}

function RaceTrack({ hs, os, running, hName, oName }: { hs: number; os: number; running: boolean; hName: string; oName: string }) {
  const [h, setH] = useState(400);
  const road = useRef(0); road.current = (Math.max(hs, os) * 12) % 60;
  const lead = Math.tanh((hs - os) / 40);
  const yA = h * 0.5 - lead * h * 0.25; const yB = h * 0.5 + lead * h * 0.25;
  const Car = ({ y, color, label }: { y: number; color: string; label: string }) => (
    <View style={[st.car, { top: y - 34 }]}>
      <Text style={st.carLabel} numberOfLines={1}>{label}</Text>
      <View style={[st.carBody, { backgroundColor: color }]}><View style={st.carGlass} /></View>
    </View>
  );
  return (
    <View style={st.track} onLayout={(e) => setH(e.nativeEvent.layout.height)} pointerEvents="none">
      {Array.from({ length: Math.ceil(h / 60) + 1 }, (_, i) => <View key={i} style={[st.dash, { top: i * 60 - 60 + road.current }]} />)}
      <View style={[st.lane, { left: 0 }]}><Car y={yA} color={BLUE} label={hName} /></View>
      <View style={[st.lane, { right: 0 }]}><Car y={yB} color={AMBER} label={oName} /></View>
      {!running && <View style={StyleSheet.absoluteFill} />}
    </View>
  );
}

function Countdown({ n }: { n: number }) {
  return <View style={st.count} pointerEvents="none"><Text style={st.countT}>{n}</Text><Text style={st.sub}>Get ready…</Text></View>;
}

function ResultOverlay({ game, h, o, me, coins, onClose }: { game: GameSession; h?: MiniProfile; o?: MiniProfile; me: string; coins: number | null; onClose: () => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(a, { toValue: 1, useNativeDriver: true, friction: 5 }).start(); }, [a]);
  const draw = !game.winner_id;
  const w = game.winner_id === game.host_id ? h : o;
  const iWon = game.winner_id === me;
  const player = me === game.host_id || me === game.opponent_id;
  const confetti = useMemo(() => Array.from({ length: 18 }, (_, i) => ({ i, x: (i * 53) % 100, c: ['#FFD700', OR, BLUE, AMBER, '#FF2D55'][i % 5] })), []);
  return (
    <View style={st.result}>
      {!draw && confetti.map((c) => <Animated.View key={c.i} style={[st.confetti, { left: `${c.x}%`, backgroundColor: c.c, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [-40, 260 + (c.i % 5) * 40] }) }, { rotate: `${c.i * 40}deg` }] }]} />)}
      <Animated.View style={[st.resultCard, { transform: [{ scale: a }] }]}>
        <Text style={{ fontSize: 44 }}>{draw ? '🤝' : '🏆'}</Text>
        {!draw && <VipAvatar userId={game.winner_id} uri={w?.avatar_url} name={nameOf(w)} size={72} />}
        <Text style={[st.h, { fontSize: 20, marginTop: 8 }]}>{draw ? "It's a draw!" : `${nameOf(w)} wins!`}</Text>
        <Text style={st.sub}>{game.result === 'forfeit' ? 'Opponent left the game' : `${Math.floor(game.host_score)} m  vs  ${Math.floor(game.opp_score)} m`}</Text>
        <View style={st.stakeBox}>
          <Text style={st.stakeT}>{draw ? `🪙 ${formatCoins(game.stake)} refunded` : `+🪙 ${formatCoins(game.payout)}`}</Text>
          {player && <Text style={st.sub}>{iWon ? 'Added to your wallet' : draw ? 'Stakes returned to both players' : 'Better luck next time'}{coins !== null ? ` · balance 🪙 ${formatCoins(coins)}` : ''}</Text>}
        </View>
        <Pressable onPress={onClose} style={[st.btn, { backgroundColor: OR, alignSelf: 'stretch', marginTop: 14 }]}><Text style={[st.btnT, { color: '#000' }]}>Back to live</Text></Pressable>
      </Animated.View>
    </View>
  );
}

/** Current user id helper for the global invite listener. */
export function useMyId(session: unknown) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { void myId().then(setId).catch(() => setId(null)); }, [session]);
  return id;
}

const st = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '88%', backgroundColor: '#14141a', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, paddingBottom: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  h: { color: '#fff', fontSize: 16, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 11 },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  warn: { color: '#FF6B6B', fontSize: 12, marginTop: 6, fontWeight: '700' },
  iconBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, paddingHorizontal: 12, height: 40 },
  searchIn: { flex: 1, color: '#fff', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  rowOn: { borderColor: OR, backgroundColor: 'rgba(255,165,0,0.08)' },
  name: { color: '#fff', fontSize: 13, fontWeight: '800', flexShrink: 1 },
  badge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeT: { color: '#fff', fontSize: 9, fontWeight: '900' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  chipIn: { width: 80, color: '#fff', fontSize: 12, textAlign: 'center' },
  chipOn: { backgroundColor: OR, borderColor: OR },
  chipT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  btn: { height: 46, borderRadius: 99, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  btnT: { color: '#fff', fontWeight: '900', fontSize: 14 },
  ring: { width: 64, height: 64, borderRadius: 32, borderWidth: 3, borderColor: OR, alignItems: 'center', justifyContent: 'center' },
  ringT: { color: OR, fontSize: 22, fontWeight: '900' },
  center: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  invite: { width: '100%', maxWidth: 360, alignItems: 'center', backgroundColor: '#17171f', borderRadius: 24, padding: 20, borderWidth: 1, borderColor: 'rgba(255,165,0,0.4)', overflow: 'hidden' },
  inviteGlow: { position: 'absolute', top: -80, width: 240, height: 160, borderRadius: 120, backgroundColor: 'rgba(255,165,0,0.18)' },
  stakeBox: { alignItems: 'center', marginTop: 12, backgroundColor: 'rgba(255,215,0,0.08)', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 16, alignSelf: 'stretch' },
  stakeT: { color: '#FFD700', fontSize: 20, fontWeight: '900' },
  bar: { alignSelf: 'stretch', height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 12, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: OR },
  vs: { marginHorizontal: 10, marginTop: 70, padding: 8, borderRadius: 18, backgroundColor: 'rgba(12,12,20,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', zIndex: 15 },
  vsSide: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  vsAv: { borderWidth: 2, borderRadius: 24, padding: 1 },
  vsName: { color: '#fff', fontSize: 11, fontWeight: '800' },
  vsScore: { fontSize: 15, fontWeight: '900' },
  vsSup: { color: 'rgba(255,255,255,0.6)', fontSize: 9 },
  vsMark: { color: '#FF2D55', fontSize: 22, fontWeight: '900', fontStyle: 'italic', textShadowColor: 'rgba(255,45,85,0.6)', textShadowRadius: 8 },
  vsTime: { color: '#fff', fontSize: 11, fontWeight: '800' },
  vsPot: { color: '#FFD700', fontSize: 10, fontWeight: '800' },
  supBar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 6 },
  arena: { flex: 1, marginTop: 6 },
  track: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, marginHorizontal: '18%', backgroundColor: 'rgba(40,40,48,0.75)', borderLeftWidth: 3, borderRightWidth: 3, borderColor: '#fff', overflow: 'hidden' },
  dash: { position: 'absolute', left: '50%', marginLeft: -2, width: 4, height: 30, backgroundColor: 'rgba(255,255,255,0.7)' },
  lane: { position: 'absolute', top: 0, bottom: 0, width: '50%', alignItems: 'center' },
  car: { position: 'absolute', alignItems: 'center', width: 80 },
  carLabel: { color: '#fff', fontSize: 9, fontWeight: '800', marginBottom: 2, maxWidth: 80 },
  carBody: { width: 34, height: 56, borderRadius: 10, alignItems: 'center', paddingTop: 10, borderWidth: 2, borderColor: 'rgba(0,0,0,0.3)' },
  carGlass: { width: 22, height: 14, borderRadius: 4, backgroundColor: '#bfe9ff' },
  count: { position: 'absolute', top: '25%', alignSelf: 'center', alignItems: 'center' },
  countT: { color: '#fff', fontSize: 72, fontWeight: '900', textShadowColor: OR, textShadowRadius: 16 },
  gas: { position: 'absolute', right: 10, top: '18%', width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff', zIndex: 30 },
  gasT: { color: '#000', fontSize: 20, fontWeight: '900' },
  gasS: { color: '#000', fontSize: 9, fontWeight: '700' },
  supportRow: { position: 'absolute', top: 8, left: 8, right: 8, flexDirection: 'row', justifyContent: 'space-between', zIndex: 30 },
  support: { width: '48%', alignItems: 'center', padding: 6, borderRadius: 12, borderWidth: 1.5, backgroundColor: 'rgba(0,0,0,0.55)' },
  supportT: { color: '#fff', fontSize: 11, fontWeight: '800' },
  result: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: 24 },
  resultCard: { width: '100%', maxWidth: 340, alignItems: 'center', backgroundColor: '#17171f', borderRadius: 24, padding: 20, borderWidth: 1, borderColor: 'rgba(255,215,0,0.5)' },
  confetti: { position: 'absolute', top: 0, width: 8, height: 14, borderRadius: 2 },
});
