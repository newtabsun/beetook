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

function Banner({ name, uri, uid, text, onPress, onJoin, ms }: { name: string; uri?: string | null; uid?: string; text: string; onPress?: () => void; onJoin?: () => void; ms?: number }) {
  const left = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!ms) return undefined;
    left.setValue(1);
    const a = Animated.timing(left, { toValue: 0, duration: ms, easing: Easing.linear, useNativeDriver: true, isInteraction: false });
    a.start();
    return () => a.stop();
  }, [ms, left]);
  return (
    <Pressable accessibilityLabel={`Buzz from ${name}: ${text}`} onPress={onPress} disabled={!onPress} style={s.banner}>
      <View pointerEvents="none"><VipAvatar userId={uid} uri={uri} name={name} size={36} /></View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={s.tag}><Text style={s.tagT}>BUZZ</Text></View>
          <Text style={s.name} numberOfLines={1}>{name} is live</Text>
        </View>
        <Text style={s.body} numberOfLines={2}>{text}</Text>
      </View>
      {onJoin && <Pressable accessibilityLabel="Join this live" onPress={onJoin} style={s.join}><Text style={s.joinT}>Join</Text></Pressable>}
      {!!ms && <View style={s.track}><Animated.View style={[s.fill, { transform: [{ translateX: left.interpolate({ inputRange: [0, 1], outputRange: [-400, 0] }) }] }]} /></View>}
    </Pressable>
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
    Animated.timing(slide, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [id, slide]);
  const join = (b: string, r: LiveRoom) => { countBuzzJoin(b); hide(b); setMenu(null); onJoin(r); };
  return (
    <>
      {show && (
        <Animated.View testID="buzz-banner" pointerEvents="box-none" style={[s.layer, { opacity: slide, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] }) }] }]}>
          <Banner key={show.buzz.id} name={nameOf(show.host)} uri={show.host?.avatar_url} uid={show.room.host_id} text={show.buzz.body} ms={Math.max(500, show.until - serverNow())}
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
              : <Text style={s.sub}>End your own live first to join another one.</Text>}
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
  if (b.refunded) return `Live ended early · 🪙 ${formatCoins(b.refunded)} returned`;
  if (b.hidden) return 'Removed by the Bee Took team';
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
    try { await sendBuzz(room.id, clean); setText(''); void refresh(); load(); notify('Buzz sent', 'It appears in the other lives in a few seconds.'); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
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
        <Text style={s.sub}>{mine ? 'Bring viewers from other lives to yours.' : `Bring viewers from other lives to ${nameOf(host)}'s live.`} Your text is shown {BUZZ_SHOWS} times, 10 seconds each, in every other live, with a Join button.</Text>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
          <TextInput value={text} onChangeText={(t) => { setText(t.replace(/\n/g, ' ')); setErr(''); }} maxLength={BUZZ_MAX} placeholder="Write something that makes people come…" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
          <Text style={[s.sub, { textAlign: 'right', marginTop: 2 }]}>{text.length}/{BUZZ_MAX}</Text>
          <Text style={s.lbl}>Preview</Text>
          <Banner name={nameOf(host)} uri={host?.avatar_url} uid={room.host_id} text={clean || 'Your text appears here'} onJoin={() => undefined} />
          <Text style={[s.sub, { marginTop: 10 }]}>{reach === null ? ' ' : reach === 0 ? 'No other live is running right now, so nobody would see it.' : `Reaches ${reach} other live${reach === 1 ? '' : 's'} right now.`} No links or phone numbers. If the live ends early, unused showings are paid back.</Text>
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
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingLeft: 10, paddingRight: 8, paddingVertical: 7, borderRadius: 18, backgroundColor: 'rgba(22,16,4,0.94)', borderWidth: 1.5, borderColor: OR, overflow: 'hidden' },
  tag: { backgroundColor: OR, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  tagT: { color: '#000', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  name: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '700', flexShrink: 1 },
  body: { color: '#fff', fontSize: 13, fontWeight: '800', lineHeight: 17 },
  join: { minWidth: 58, height: 36, borderRadius: 18, backgroundColor: '#FF2D55', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  joinT: { color: '#fff', fontWeight: '900', fontSize: 13 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2.5, backgroundColor: 'rgba(255,165,0,0.2)', overflow: 'hidden' },
  fill: { width: 400, height: 2.5, backgroundColor: OR },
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
