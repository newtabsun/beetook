// Live game UI: host invite sheet, global incoming-invite modal, VS card + duel stage, support and results.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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
  GAME_TABLE, cancelInvite, fetchIncomingInvites, findOpponents, forfeitGame, gameMove, gameName, getHostingRoom, inviteToGame,
  respondInvite, settleGame, useGameActions, useGameSession, type ActionRow, type Candidate, type GameSession,
} from '../../lib/games';
import { useRaceAudio } from './useRaceAudio';
import { MOVE_COOLDOWN, MOVE_COST, baselineDistance, carState, cooldownLeft, type MoveKind } from './carRace';
import { subscribeTables } from '../../lib/api';
import { colors } from '../../theme';

const OR = colors.primary;
const BLUE = '#06b6d4';
const AMBER = '#22c55e'; // car 2 (green)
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
  const isPlayer = side !== null;
  const { game: live } = useGameSession(game.id);
  const session = live ?? game;
  useEffect(() => { void fetchMiniProfiles([game.host_id, game.opponent_id]).then(setPeople); }, [game.host_id, game.opponent_id]);

  const startsIn = secsLeft(session.started_at, now);
  const left = secsLeft(session.ends_at, now);
  const running = session.status === 'active' && startsIn === 0 && left > 0;

  // settlement: any client may trigger; the server only acts after ends_at and pays exactly once
  const settling = useRef(false);
  useEffect(() => {
    if (session.status !== 'active' || left > 0 || settling.current) return;
    settling.current = true;
    const t = setTimeout(() => void settleGame(session.id).catch(() => undefined).finally(() => { settling.current = false; }), 1200);
    return () => clearTimeout(t);
  }, [left, session.status, session.id]);
  useEffect(() => { if (session.status === 'finished') { void refreshWallet(); const t = setTimeout(onDone, 10_000); return () => clearTimeout(t); } }, [session.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!onForfeitRef) return;
    onForfeitRef.current = isPlayer && session.status === 'active' ? () => void forfeitGame(session.id).catch(() => undefined) : null;
    return () => { onForfeitRef.current = null; };
  }, [isPlayer, session.status, session.id, onForfeitRef]);

  const h = people[session.host_id]; const o = people[session.opponent_id];
  const moves = useGameActions(session.id, running);
  const startedAt = session.started_at ? Date.parse(session.started_at) : null;
  const dur = session.duration_s;

  // smooth 60 fps clock: distances come from paid moves + elapsed time, so every phone shows the same race
  const clock = useRef(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    if (session.status !== 'active') return;
    let raf = 0;
    const loop = () => { clock.current = Date.now(); tick((n) => (n + 1) % 1e6); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [session.status]);
  const nowMs = running ? clock.current : startedAt ? startedAt + dur * 1000 : Date.now();
  const a = carState(moves, 0, startedAt, dur, nowMs);
  const b = carState(moves, 1, startedAt, dur, nowMs);
  const ref = Math.max(baselineDistance(dur), a.d, b.d, 1);

  const LEVELS = [0, 0.35, 0.7, 1] as const;
  const [level, setLevel] = useState(2);
  const muted = LEVELS[level] === 0;
  const [speeds, setSpeeds] = useState({ 0: 0, 1: 0 });
  useEffect(() => {
    const t = setInterval(() => setSpeeds({ 0: Math.round(a.d > 0 || running ? a.v : 0), 1: Math.round(b.d > 0 || running ? b.v : 0) }), 150);
    return () => clearInterval(t);
  }, [a.v, b.v, running]);
  const audio = useRaceAudio(speeds, running && !muted, LEVELS[level]);
  const lastSkid = useRef('');
  useEffect(() => {
    const last = moves.filter((m) => m.kind === 'brake').pop();
    if (last && last.action_id !== lastSkid.current) { lastSkid.current = last.action_id; audio.skid(); }
  }, [moves]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!running) audio.stop(); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  const [busyKind, setBusyKind] = useState<string | null>(null);
  const mineSide = side;
  const canPay = (cost: number) => coins === null || coins >= cost;
  const doMove = async (targetSide: 0 | 1, kind: MoveKind) => {
    if (!running) return;
    if (!canPay(MOVE_COST[kind])) { notify('Not enough coins', 'Recharge your wallet to keep playing.'); return; }
    setBusyKind(`${kind}${targetSide}`);
    try {
      const r = await gameMove(session.id, targetSide, kind);
      void refreshWallet();
      if (kind === 'brake') audio.skid();
      if (r.coins === 0) notify('Balance empty', 'Recharge to continue supporting.');
    } catch (e) { notify(kind === 'gas' ? 'Boost failed' : 'Brake failed', friendlyError(e)); } finally { setBusyKind(null); }
  };

  useEffect(() => {
    const unknown = [...new Set(moves.map((m) => m.actor_id))].filter((u) => !people[u]);
    if (unknown.length) void fetchMiniProfiles(unknown).then((m) => setPeople((cur) => ({ ...cur, ...m }))).catch(() => undefined);
  }, [moves, people]);
  const feed = moves.slice(-4).reverse();
  const feedText = (m: ActionRow) => {
    const who = m.actor_id === session.host_id ? nameOf(h) : m.actor_id === session.opponent_id ? nameOf(o) : nameOf(people[m.actor_id]);
    const car = (m.side as 0 | 1) === 0 ? 'blue' : 'green';
    return `${who} ${m.kind === 'gas' ? 'boosted' : 'braked'} the ${car} car · 🪙 ${m.coins}`;
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <VsCard game={session} h={h} o={o} hs={a.d} os={b.d} left={session.status === 'active' ? (startsIn ? dur : left) : 0} />

      <View style={st.arena} pointerEvents="box-none">
        <RaceTrack a={a.d} b={a ? b.d : 0} ref_={ref} hName={nameOf(h)} oName={nameOf(o)} running={running} />

        <View style={st.arenaTop} pointerEvents="box-none">
          <Pressable accessibilityLabel="Engine sound volume" onPress={() => setLevel((l) => (l + 1) % LEVELS.length)} style={st.volBtn}>
            <Icon name={muted ? 'mute' : 'volume'} size={15} color="#fff" />
            <View style={{ flexDirection: 'row', gap: 2, alignItems: 'flex-end' }}>
              {[1, 2, 3].map((i) => <View key={i} style={{ width: 3, height: 4 + i * 3, borderRadius: 1, backgroundColor: i <= level ? '#fff' : 'rgba(255,255,255,0.25)' }} />)}
            </View>
          </Pressable>
          <View style={{ flex: 1 }} />
          {coins !== null && <View style={st.coinPill}><Text style={st.coinT}>🪙 {formatCoins(coins)}</Text></View>}
        </View>

        {startsIn > 0 && session.status === 'active' && <Countdown n={startsIn} />}

        {running && (
          <View style={st.feed}>
            {feed.map((m) => <Text key={m.action_id} style={st.feedRow}>{feedText(m)}</Text>)}
          </View>
        )}

        {running && isPlayer && mineSide !== null && (
          <View style={st.controls}>
            <Ctrl label="BOOST MY CAR" sub={`🚀 tap · 🪙 ${MOVE_COST.gas}`} color={mineSide === 0 ? BLUE : AMBER}
              cd={cooldownLeft(moves, me, 'gas', nowMs)} wait={MOVE_COOLDOWN.gas} busy={busyKind === `gas${mineSide}`}
              onPress={() => void doMove(mineSide, 'gas')} />
            <Ctrl label="BRAKE RIVAL" sub={`🛑 tap · 🪙 ${MOVE_COST.brake}`} color="#FF3B30"
              cd={cooldownLeft(moves, me, 'brake', nowMs)} wait={MOVE_COOLDOWN.brake} busy={busyKind === `brake${1 - mineSide}`}
              onPress={() => void doMove((1 - mineSide) as 0 | 1, 'brake')} />
          </View>
        )}

        {running && !isPlayer && (
          <View style={st.viewerBar}>
            {([0, 1] as const).map((sd) => (
              <View key={sd} style={[st.viewerCol, { borderColor: sd === 0 ? BLUE : AMBER }]}>
                <Text style={st.viewerName} numberOfLines={1}>{nameOf(sd === 0 ? h : o)}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Ctrl small label="🚀" sub={`🪙 ${MOVE_COST.gas}`} color={sd === 0 ? BLUE : AMBER}
                    cd={cooldownLeft(moves, me, 'gas', nowMs)} wait={MOVE_COOLDOWN.gas} busy={busyKind === `gas${sd}`}
                    onPress={() => void doMove(sd, 'gas')} />
                  <Ctrl small label="🛑" sub={`🪙 ${MOVE_COST.brake}`} color="#FF3B30"
                    cd={cooldownLeft(moves, me, 'brake', nowMs)} wait={MOVE_COOLDOWN.brake} busy={busyKind === `brake${sd}`}
                    onPress={() => void doMove(sd, 'brake')} />
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      {session.status === 'finished' && <ResultOverlay game={session} h={h} o={o} me={me} coins={coins} onClose={onDone} />}
    </View>
  );
}

function Ctrl({ label, sub, color, cd, wait, busy, small, onPress }: { label: string; sub: string; color: string; cd: number; wait: number; busy: boolean; small?: boolean; onPress: () => void }) {
  const cooling = cd > 0;
  return (
    <Pressable accessibilityLabel={`${label} ${sub}`} disabled={cooling || busy} onPress={onPress}
      style={({ pressed }) => [small ? st.ctrlS : st.ctrl, { borderColor: color, backgroundColor: cooling ? 'rgba(0,0,0,0.6)' : color + '33' },
        pressed && !cooling && { transform: [{ scale: 0.95 }] }, (cooling || busy) && { opacity: 0.55 }]}>
      <Text style={[small ? st.ctrlST : st.ctrlT, { color: cooling ? 'rgba(255,255,255,0.7)' : '#fff' }]}>
        {cooling ? `${(cd / 1000).toFixed(1)}s` : busy ? '…' : label}
      </Text>
      <Text style={st.ctrlSub}>{cooling ? 'cooling down' : sub}</Text>
      {cooling && <View style={[st.cdBar, { width: `${Math.max(0, Math.min(100, 100 - (cd / wait) * 100))}%`, backgroundColor: color }]} />}
    </Pressable>
  );
}

function VsCard({ game, h, o, hs, os, left }: { game: GameSession; h?: MiniProfile; o?: MiniProfile; hs: number; os: number; left: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => { const a = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }), Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true })])); a.start(); return () => a.stop(); }, [pulse]);
  const total = game.host_support + game.opp_support;
  const share = total ? game.host_support / total : 0.5;
  const leader = hs === os ? 0 : hs > os ? 0 : 1;
  const P = ({ p, score, color, sup, right, lead }: { p?: MiniProfile; score: number; color: string; sup: number; right?: boolean; lead: boolean }) => (
    <View style={[st.vsSide, right && { flexDirection: 'row-reverse' }]}>
      <View style={[st.vsAv, { borderColor: color }]}><VipAvatar userId={p?.id} uri={p?.avatar_url} name={nameOf(p)} size={38} status={false} liveBadge={false} /></View>
      <View style={{ flexShrink: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {lead && <Text>{'👑'}</Text>}
          <Text style={st.vsName} numberOfLines={1}>{nameOf(p)}</Text>
        </View>
        <Text style={[st.vsScore, { color }]}>{Math.round(score)} m</Text>
        <Text style={st.vsSup}>📣 {formatCoins(sup)}</Text>
      </View>
    </View>
  );
  return (
    <View style={st.vs} testID="vs-card">
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <P p={h} score={hs} color={BLUE} sup={game.host_support} lead={leader === 0 && hs !== os} />
        <View style={{ alignItems: 'center', width: 64 }}>
          <Animated.Text style={[st.vsMark, { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }]}>VS</Animated.Text>
          <Text style={st.vsTime}>{mmss(left)}</Text>
          <Text style={st.vsPot}>🪙 {formatCoins(game.stake * 2)}</Text>
        </View>
        <P p={o} score={os} color={AMBER} sup={game.opp_support} right lead={leader === 1} />
      </View>
      <View style={st.supBar}><View style={{ flex: share, backgroundColor: BLUE }} /><View style={{ flex: 1 - share, backgroundColor: AMBER }} /></View>
    </View>
  );
}

const CAR_PNG = [require('../../../assets/games/car-racing/car_1.png'), require('../../../assets/games/car-racing/car_2.png')];

function RaceTrack({ a, b, ref_, hName, oName, running }: { a: number; b: number; ref_: number; hName: string; oName: string; running: boolean }) {
  const [size, setSize] = useState({ w: 240, h: 400 });
  const road = useRef(0);
  const yA = useRef(size.h * 0.5); const yB = useRef(size.h * 0.5);
  const smooth = useRef({ a: size.h * 0.5, b: size.h * 0.5, road: 0 });
  const [, tick] = useState(0);
  const lead = Math.tanh((a - b) / 60);

  useEffect(() => {
    if (!running) return;
    let raf = 0; let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min((t - last) / 1000, 0.1); last = t;
      const s = smooth.current;
      const k = 1 - Math.exp(-dt * 2.6);
      s.a += ((size.h * 0.5) - lead * size.h * 0.27 - s.a) * k;
      s.b += ((size.h * 0.5) + lead * size.h * 0.27 - s.b) * k;
      s.road = (s.road + 260 * dt) % 64;
      yA.current = s.a; yB.current = s.b; road.current = s.road;
      tick((n) => (n + 1) % 1e6);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, lead, size.h]);

  const progress = (d: number, color: string, label: string, mine: boolean) => (
    <View style={st.progRow} pointerEvents="none">
      <Text style={[st.progLbl, { color }]} numberOfLines={1}>{mine ? 'YOU' : label}</Text>
      <View style={st.progTrack}><View style={[st.progFill, { width: `${Math.min(100, (d / ref_) * 100)}%`, backgroundColor: color }]} /></View>
      <Text style={st.progM}>{Math.round(d)} m</Text>
    </View>
  );

  const Car = ({ y, side, label }: { y: number; side: 0 | 1; label: string }) => (
    <View style={[st.car, { top: y - 40 }]} pointerEvents="none">
      <Text style={[st.carLabel, { color: side === 0 ? BLUE : AMBER }]} numberOfLines={1}>{label}</Text>
      <Image source={CAR_PNG[side]} style={st.carImg} resizeMode="contain" />
      <View style={[st.carGlow, { backgroundColor: (side === 0 ? BLUE : AMBER) + '44' }]} />
    </View>
  );

  return (
    <View style={st.trackWrap} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} pointerEvents="none">
      <View style={st.track}>
        {Array.from({ length: Math.ceil(size.h / 64) + 2 }, (_, i) => <View key={i} style={[st.dash, { top: i * 64 - 64 + road.current }]} />)}
        <View style={[st.edge, { left: 0 }]} /><View style={[st.edge, { right: 0 }]} />
        <View style={[st.lane, { left: 0 }]}><Car y={yA.current} side={0} label={hName} /></View>
        <View style={[st.lane, { right: 0 }]}><Car y={yB.current} side={1} label={oName} /></View>
      </View>
      <View style={st.prog} pointerEvents="none">
        {progress(a, BLUE, hName, false)}
        {progress(b, AMBER, oName, false)}
      </View>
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
  trackWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  arenaTop: { position: 'absolute', top: 6, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', zIndex: 30 },
  volBtn: { height: 32, paddingHorizontal: 10, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  muteBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  coinPill: { backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(255,215,0,0.5)' },
  coinT: { color: '#FFD700', fontSize: 11, fontWeight: '900' },
  feed: { position: 'absolute', bottom: 8, left: 10, right: 10, gap: 2, zIndex: 25 },
  feedRow: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  controls: { position: 'absolute', bottom: 76, left: 10, right: 10, flexDirection: 'row', justifyContent: 'space-between', gap: 10, zIndex: 40 },
  ctrl: { flex: 1, minHeight: 62, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, overflow: 'hidden' },
  ctrlT: { fontSize: 13, fontWeight: '900' },
  ctrlSub: { color: 'rgba(255,255,255,0.75)', fontSize: 9, fontWeight: '700', marginTop: 2 },
  ctrlS: { width: 74, height: 50, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ctrlST: { fontSize: 17, fontWeight: '900' },
  cdBar: { position: 'absolute', bottom: 0, left: 0, height: 3 },
  viewerBar: { position: 'absolute', bottom: 76, left: 8, right: 8, flexDirection: 'row', gap: 8, zIndex: 40 },
  viewerCol: { flex: 1, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', borderRadius: 14, padding: 6, backgroundColor: 'rgba(0,0,0,0.45)', gap: 6, alignItems: 'center' },
  viewerName: { color: '#fff', fontSize: 10, fontWeight: '800', maxWidth: '100%' },
  prog: { position: 'absolute', top: 6, left: 8, right: 8, gap: 4 },
  progRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  progLbl: { fontSize: 9, fontWeight: '900', width: 54 },
  progTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  progFill: { height: 6, borderRadius: 3 },
  progM: { color: '#fff', fontSize: 9, fontWeight: '800', width: 44, textAlign: 'right' },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 4, backgroundColor: 'rgba(255,255,255,0.85)' },
  carImg: { width: 46, height: 66 },
  carGlow: { position: 'absolute', bottom: 2, width: 42, height: 10, borderRadius: 5 },
});
