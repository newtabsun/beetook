// Buzz UI: the banner that slides into other lives, its small menu, and the sheet where somebody buys one.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppModal } from '../../components/AppModal';
import { Icon } from '../../components/Icons';
import { VipAvatar } from '../../components/Vip';
import { ReportSheet } from '../../components/ReportSheet';
import { notify } from '../../lib/notify';
import { friendlyError } from '../../lib/errors';
import { formatCoins, useWallet } from '../../lib/wallet';
import type { LiveRoom, MiniProfile } from '../../lib/api';
import { BUZZ_MAX, BUZZ_PRICE, BUZZ_SHOWS, countBuzzJoin, myBuzzes, otherLives, sendBuzz, shownCount, useBuzz, type Buzz } from '../../lib/buzz';
import { serverNow } from '../../lib/serverClock';
import { colors } from '../../theme';

const OR = colors.primary;
const nameOf = (p?: MiniProfile) => p?.display_name || p?.username || 'Live';

/** Four looks, chosen by the message, so two Buzzes in a row rarely look the same. */
const LOOKS = [
  { bg: '#2A1A00', line: '#FFB020', chip: '#FFB020', chipT: '#000', btn: '#FF2D55' },
  { bg: '#2B0A22', line: '#FF4FA3', chip: '#FF4FA3', chipT: '#fff', btn: '#7C5CFF' },
  { bg: '#061F2E', line: '#28C8FF', chip: '#28C8FF', chipT: '#00222E', btn: '#FF7A00' },
  { bg: '#0B2414', line: '#3BE38B', chip: '#3BE38B', chipT: '#00210F', btn: '#FF2D55' },
];
const lookOf = (id: string) => LOOKS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % LOOKS.length];
/** The full label stays this long, then folds into a small one: read once, and the live is free again. */
const FULL_MS = 6500;

function Banner({ id, name, uri, uid, text, onPress, onJoin, ms, loop }: { id: string; name: string; uri?: string | null; uid?: string; text: string; onPress?: () => void; onJoin?: () => void; ms?: number; loop?: boolean }) {
  const look = lookOf(id);
  const shine = useRef(new Animated.Value(0)).current;
  const beat = useRef(new Animated.Value(1)).current;
  const words = useRef(new Animated.Value(0)).current;
  const fold = useRef(new Animated.Value(0)).current; // 0 = full label, 1 = small pill
  const [small, setSmall] = useState(false);
  const [w, setW] = useState(340);
  useEffect(() => {
    const opt = { useNativeDriver: true, isInteraction: false } as const;
    const run = Animated.parallel([
      Animated.loop(Animated.sequence([Animated.delay(500), Animated.timing(shine, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), ...opt }), Animated.timing(shine, { toValue: 0, duration: 0, ...opt }), Animated.delay(1500)])),
      Animated.loop(Animated.sequence([Animated.timing(beat, { toValue: 1.07, duration: 480, easing: Easing.inOut(Easing.quad), ...opt }), Animated.timing(beat, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.quad), ...opt })])),
    ]);
    run.start();
    Animated.timing(words, { toValue: 1, duration: 420, delay: 180, easing: Easing.out(Easing.back(1.4)), ...opt }).start();
    return () => run.stop();
  }, [shine, beat, words]);
  const life = useRef(ms).current; // fixed when it appears: the room re-renders often and must not restart the timer
  useEffect(() => {
    if (!life || life < FULL_MS || loop) return undefined;
    const t = setTimeout(() => { setSmall(true); Animated.timing(fold, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(); }, FULL_MS);
    return () => clearTimeout(t);
  }, [life, loop, fold]);
  return (
    <View pointerEvents="box-none" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Animated.View pointerEvents={small ? 'none' : 'auto'} style={{ opacity: fold.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0, 0] }), transform: [{ translateX: fold.interpolate({ inputRange: [0, 1], outputRange: [0, 60] }) }, { scale: fold.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }) }] }}>
        <Pressable accessibilityLabel={`Buzz from ${name}: ${text}`} onPress={onPress} disabled={!onPress} style={[s.banner, { backgroundColor: look.bg, borderColor: look.line }]}>
          <View pointerEvents="none"><VipAvatar userId={uid} uri={uri} name={name} size={38} /></View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={[s.tag, { backgroundColor: look.chip }]}><Text style={[s.tagT, { color: look.chipT }]}>🐝 BUZZ</Text></View>
              <Text style={s.name} numberOfLines={1}>{name} is live</Text>
            </View>
            <Animated.View style={{ opacity: words, transform: [{ translateY: words.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}><Text style={s.body} numberOfLines={2}>{text}</Text></Animated.View>
          </View>
          {onJoin && <Animated.View style={{ transform: [{ scale: beat }] }}><Pressable accessibilityLabel="Join this live" onPress={onJoin} style={[s.join, { backgroundColor: look.btn }]}><Text style={s.joinT}>Join</Text></Pressable></Animated.View>}
          <Animated.View pointerEvents="none" style={[s.shine, { transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-70, w + 30] }) }, { rotate: '18deg' }] }]} />
        </Pressable>
      </Animated.View>
      {small && (
        <Animated.View style={[s.smallBox, { opacity: fold, transform: [{ scale: fold.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>
          <Pressable accessibilityLabel={`Buzz from ${name}`} onPress={onJoin ?? onPress} style={[s.small, { backgroundColor: look.bg, borderColor: look.line }]}>
            <View pointerEvents="none"><VipAvatar userId={uid} uri={uri} name={name} size={24} /></View>
            <Text style={s.joinT}>{onJoin ? 'Join' : '🐝'}</Text>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

/** Shows the Buzz of the moment. `canJoin` is false for the host of this live: he cannot leave his own room. */
export function BuzzLayer({ roomId, enabled, canJoin, onJoin }: { roomId: string; enabled: boolean; canJoin: boolean; onJoin: (r: LiveRoom) => void }) {
  const { show, hide } = useBuzz(roomId, enabled);
  const slide = useRef(new Animated.Value(0)).current;
  const [menu, setMenu] = useState<{ id: string; name: string; text: string; room: LiveRoom } | null>(null);
  const [report, setReport] = useState<{ id: string; name: string } | null>(null);
  const id = show?.buzz.id;
  useEffect(() => {
    if (!id) return;
    slide.setValue(0);
    Animated.spring(slide, { toValue: 1, friction: 8, tension: 70, useNativeDriver: true }).start();
  }, [id, slide]);
  const join = (b: string, r: LiveRoom) => { countBuzzJoin(b); hide(b); setMenu(null); onJoin(r); };
  return (
    <>
      {show && (
        <Animated.View testID="buzz-banner" pointerEvents="box-none" style={[s.layer, { opacity: slide.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] }) }] }]}>
          <Banner key={show.buzz.id} id={show.buzz.id} name={nameOf(show.host)} uri={show.host?.avatar_url} uid={show.room.host_id} text={show.buzz.body} ms={Math.max(500, show.until - serverNow())}
            onPress={() => setMenu({ id: show.buzz.id, name: nameOf(show.host), text: show.buzz.body, room: show.room })} onJoin={canJoin ? () => join(show.buzz.id, show.room) : undefined} />
        </Animated.View>
      )}
      {menu && (
        <AppModal onRequestClose={() => setMenu(null)}>
          <Pressable style={{ flex: 1 }} onPress={() => setMenu(null)} />
          <View style={s.sheet}>
            <Text style={s.h}>{menu.name} is live</Text>
            <Text style={s.sub}>“{menu.text}”</Text>
            {canJoin ? <Pressable onPress={() => join(menu.id, menu.room)} style={[s.btn, { backgroundColor: OR }]}><Text style={[s.btnT, { color: '#000' }]}>Join this live{menu.room.join_fee ? ` · entry 🪙 ${formatCoins(menu.room.join_fee)}` : ''}</Text></Pressable>
              : <Text style={s.sub}>End your live first to join</Text>}
            <Pressable onPress={() => { hide(menu.id); setMenu(null); }} style={s.btn}><Text style={s.btnT}>Hide this message</Text></Pressable>
            <Pressable onPress={() => { setReport({ id: menu.id, name: menu.name }); setMenu(null); }} style={s.btn}><Text style={[s.btnT, { color: '#FF6B5E' }]}>Report</Text></Pressable>
          </View>
        </AppModal>
      )}
      {report && <ReportSheet kind="buzz" target={report.id} name={report.name} onClose={() => { hide(report.id); setReport(null); }} />}
    </>
  );
}

const when = (b: Buzz) => {
  if (b.refunded) return `Ended early · 🪙 ${formatCoins(b.refunded)} returned`;
  if (b.hidden) return 'Removed by Bee Took';
  const done = shownCount(b);
  const next = b.shows.map((t) => Date.parse(t)).find((t) => t > serverNow());
  return `Shown ${done} of ${BUZZ_SHOWS}${next ? ` · next in ${Math.max(1, Math.round((next - serverNow()) / 1000))} s` : ''}`;
};

/** Buying a Buzz: for the host (his own live) and for viewers who want to bring people to the live they are watching. */
export function BuzzSheet({ room, me, host, mine, onClose, onRecharge }: { room: LiveRoom; me: string; host?: MiniProfile; mine: boolean; onClose: () => void; onRecharge?: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [reach, setReach] = useState<number | null>(null);
  const [past, setPast] = useState<Buzz[]>([]);
  const [, tick] = useState(0);
  const { coins, refresh } = useWallet();
  const load = () => { void otherLives(room.id).then(setReach).catch(() => undefined); void myBuzzes(room.id, me).then(setPast).catch(() => undefined); };
  useEffect(() => { load(); const t = setInterval(load, 10_000); const c = setInterval(() => tick((n) => n + 1), 1000); return () => { clearInterval(t); clearInterval(c); }; }, [room.id, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const clean = text.replace(/\s+/g, ' ').trim();
  const poor = coins !== null && coins < BUZZ_PRICE;
  const send = async () => {
    if (busy || clean.length < 3) return;
    setBusy(true); setErr('');
    try { await sendBuzz(room.id, clean); setText(''); void refresh(); load(); notify('Buzz sent', 'It appears in other lives shortly'); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <AppModal onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close Buzz" style={{ flex: 1 }} onPress={onClose} />
      <View style={s.sheet} testID="buzz-sheet">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Image source={require('../../../assets/logo.png')} style={{ width: 28, height: 28, borderRadius: 8 }} />
          <Text style={[s.h, { flex: 1 }]}>Buzz</Text>
          <Text style={s.coin}>🪙 {coins === null ? '…' : formatCoins(coins)}</Text>
        </View>
        <Text style={s.sub} numberOfLines={1}>Shown {BUZZ_SHOWS} times in every other live, with a Join button</Text>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
          <TextInput value={text} onChangeText={(t) => { setText(t.replace(/\n/g, ' ')); setErr(''); }} maxLength={BUZZ_MAX} placeholder="Write something that makes people come…" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
          <Text style={[s.sub, { textAlign: 'right', marginTop: 2 }]}>{text.length}/{BUZZ_MAX}</Text>
          <Text style={s.lbl}>Preview</Text>
          <Banner key={reach === null ? 'a' : 'b'} loop id={room.id} name={nameOf(host)} uri={host?.avatar_url} uid={room.host_id} text={clean || 'Your text appears here'} onJoin={() => undefined} />
          <Text style={[s.sub, { marginTop: 10 }]} numberOfLines={1}>{reach === null ? 'No links or phone numbers' : reach === 0 ? 'No other live is running right now' : `Reaches ${reach} live${reach === 1 ? '' : 's'} now · no links or numbers`}</Text>
          {past.map((b) => (
            <View key={b.id} style={s.past}>
              <Text style={s.body} numberOfLines={1}>{b.body}</Text>
              <Text style={s.sub}>{when(b)} · {b.joins} joined</Text>
            </View>
          ))}
        </ScrollView>
        {!!err && <Text style={s.err}>{err}</Text>}
        {poor && onRecharge ? (
          <Pressable onPress={onRecharge} style={[s.btn, { backgroundColor: OR }]}><Text style={[s.btnT, { color: '#000' }]}>Get coins</Text></Pressable>
        ) : (
          <Pressable accessibilityLabel="Send Buzz" disabled={busy || clean.length < 3 || poor || reach === 0} onPress={() => void send()} style={[s.btn, { backgroundColor: OR }, (busy || clean.length < 3 || poor || reach === 0) && { opacity: 0.45 }]}>
            {busy ? <ActivityIndicator color="#000" /> : <Text style={[s.btnT, { color: '#000' }]}>{poor ? `You need 🪙 ${formatCoins(BUZZ_PRICE)}` : `Send · 🪙 ${formatCoins(BUZZ_PRICE)}`}</Text>}
          </Pressable>
        )}
      </View>
    </AppModal>
  );
}

const s = StyleSheet.create({
  layer: { position: 'absolute', top: 66, left: 10, right: 10, zIndex: 45 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingLeft: 10, paddingRight: 8, paddingVertical: 7, borderRadius: 18, borderWidth: 1.5, overflow: 'hidden' },
  shine: { position: 'absolute', top: -30, bottom: -30, left: 0, width: 26, backgroundColor: 'rgba(255,255,255,0.16)' },
  smallBox: { position: 'absolute', right: 0, top: 6 },
  small: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, borderRadius: 18, borderWidth: 1.5, paddingLeft: 6, paddingRight: 12 },
  tag: { borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  tagT: { color: '#000', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  name: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '700', flexShrink: 1 },
  body: { color: '#fff', fontSize: 13, fontWeight: '800', lineHeight: 17 },
  join: { minWidth: 58, height: 36, borderRadius: 18, backgroundColor: '#FF2D55', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  joinT: { color: '#fff', fontWeight: '900', fontSize: 13 },
  sheet: { backgroundColor: '#161616', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 8, maxHeight: '88%' },
  h: { color: '#fff', fontSize: 18, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.65)', fontSize: 12, lineHeight: 17 },
  lbl: { color: '#fff', fontSize: 12, fontWeight: '800', marginBottom: 6 },
  coin: { color: '#FFD700', fontWeight: '900', fontSize: 14 },
  input: { marginTop: 6, minHeight: 48, borderRadius: 14, paddingHorizontal: 14, color: '#fff', fontSize: 15, backgroundColor: 'rgba(255,255,255,0.08)' },
  past: { marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)' },
  err: { color: '#FF6B6B', fontSize: 13, fontWeight: '700' },
  btn: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  btnT: { color: '#fff', fontWeight: '900', fontSize: 15 },
});
