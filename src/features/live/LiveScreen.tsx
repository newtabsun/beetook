import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createLiveRoom, endLiveRoom, fetchLiveEvents, fetchLiveRooms, sendSticker, type LiveEvent, type LiveRoom } from '../../lib/api';
import { GiftSheet } from '../social/Sheets';

import { supabase } from '../../lib/supabase';
import { notify } from '../../lib/notify';
import { Icon, type IconName } from '../../components/Icons';

const STICKERS: IconName[] = ['flame', 'thumbs', 'heart', 'star', 'sparkles'];
const isSticker = (x: string): x is IconName => (STICKERS as string[]).includes(x);
import { colors } from '../../theme';
import { CarRacingScreen } from '../games/CarRacingScreen';

const CATEGORIES = ['All', 'Music', 'Food', 'Dance', 'Fashion', 'Talk', 'Gaming'];
const LIVE_GAMES = [
  { name: 'Front War', icon: 'flag' }, { name: 'Car Racing', icon: 'car' }, { name: 'Motor Racing', icon: 'rocket' },
  { name: 'Marathon', icon: 'flame' }, { name: 'Boxing Match', icon: 'thumbs' }, { name: 'Shootout', icon: 'target' },
  { name: 'Number Spin', icon: 'coin' }, { name: 'Fast Tap', icon: 'star' }, { name: 'Gift Bomb', icon: 'gift' },
] as const satisfies readonly { name: string; icon: IconName }[];
const hostName = (r: LiveRoom) => r.host?.display_name || r.host?.username || 'Host';

function Room({ room, mine, onClose }: { room: LiveRoom; mine: boolean; onClose: () => void }) {
  const [games, setGames] = useState(false);
  const [racing, setRacing] = useState(false);
  const [gift, setGift] = useState(false);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const loadEv = useCallback(() => fetchLiveEvents(room.id).then(setEvents).catch(() => undefined), [room.id]);
  useEffect(() => { void loadEv(); const t = setInterval(() => void loadEv(), 4000); return () => clearInterval(t); }, [loadEv]);
  const sticker = async (st: string) => {
    try { await sendSticker(room.id, st); await loadEv(); } catch (e) { Alert.alert('Error', (e as Error).message); }
  };
  if (racing) return <CarRacingScreen onClose={() => setRacing(false)} />;
  const end = async () => {
    try { await endLiveRoom(room.id); onClose(); } catch (e) { Alert.alert('Error', (e as Error).message); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#111' }}>
      {room.cover_url && <Image source={{ uri: room.cover_url }} style={StyleSheet.absoluteFill} />}
      <View style={s.roomHead}>
        <View style={[s.av, { backgroundColor: colors.primary }]}><Text style={s.avT}>{hostName(room)[0]}</Text></View>
        <View style={{ flex: 1 }}><Text style={s.host}>{hostName(room)}</Text><Text style={s.sub}>LIVE · {room.category}</Text></View>
        <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={10} style={{ paddingHorizontal: 8 }}><Icon name="x" size={22} /></Pressable>
      </View>
      <Text style={s.roomTitle}>{room.title}</Text>
      {room.layout && room.layout !== 'fullscreen' ? <SeatGrid layout={room.layout} host={hostName(room)} /> : null}
      <Text style={[s.sub, { margin: 14 }]}>{room.mode === 'audio' ? 'Audio live' : 'Video live'} · streaming is not connected yet.</Text>
      <View style={s.events}>
        {events.slice(0, 8).map((e) => (
          <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {e.kind === 'gift' && <Icon name="gift" size={14} color={colors.primary} />}
            {e.kind === 'sticker' && isSticker(e.payload) ? <Icon name={e.payload} size={18} color={colors.primary} /> : <Text style={s.sub}>{e.payload}</Text>}
          </View>
        ))}
      </View>
      <View style={s.stickers}>
        {STICKERS.map((st) => <Pressable key={st} accessibilityLabel={`Sticker ${st}`} testID={`sticker-${st}`} onPress={() => void sticker(st)}><Icon name={st} size={26} color={colors.primary} /></Pressable>)}
        {!mine && <Pressable accessibilityLabel="Send gift" onPress={() => setGift(true)}><Icon name="gift" size={26} color={colors.primary} /></Pressable>}
      </View>
      {gift && <GiftSheet recipient={room.host_id} roomId={room.id} onClose={() => setGift(false)} onSent={() => void loadEv()} />}
      {mine && <Pressable onPress={() => void end()} style={s.endBtn}><Text style={s.endT}>End Live</Text></Pressable>}
      <Pressable onPress={() => setGames(true)} style={s.gamesBtn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon name="gamepad" size={18} color="#000" /><Text style={s.gamesT}>Games</Text></View></Pressable>
      <Modal visible={games} transparent animationType="slide" onRequestClose={() => setGames(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => setGames(false)} />
        <View style={s.sheet}>
          <Text style={s.sheetT}>Live games</Text>
          <View style={s.grid}>
            {LIVE_GAMES.map((g) => (
              <Pressable key={g.name} style={s.game} onPress={() => {
                if (g.name === 'Car Racing') { setGames(false); setRacing(true); } else Alert.alert(`${g.name} — Coming soon`);
              }}>
                <Icon name={g.icon} size={30} color={colors.primary} />
                <Text style={s.gName}>{g.name}</Text>
                {g.name !== 'Car Racing' && <Text style={s.soon}>Coming soon</Text>}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}

type Layout = 'fullscreen' | 'seats' | 'seats2';

/** Seat layouts (web parity): seats = 2 big + 8 small; seats2 = host column + 8 small. */
function SeatGrid({ layout, host }: { layout: Exclude<Layout, 'fullscreen'>; host: string }) {
  const Seat = ({ i, big }: { i: number; big?: boolean }) => (
    <View style={[s.seat, big && { borderColor: colors.primary }]}>
      {i === 0 ? <Text style={s.avT}>{host[0]}</Text> : <Icon name="mic" size={big ? 20 : 14} color="rgba(255,255,255,0.45)" />}
      <Text style={s.seatN}>{i === 0 ? 'Host' : `${i + 1}`}</Text>
    </View>
  );
  if (layout === 'seats') return (
    <View style={s.seatWrap}>
      <View style={s.seatRow}>{[0, 1].map((i) => <View key={i} style={{ flex: 1, aspectRatio: 1 }}><Seat i={i} big /></View>)}</View>
      <View style={s.seatRow}>{[2, 3, 4, 5].map((i) => <View key={i} style={{ flex: 1, aspectRatio: 1 }}><Seat i={i} /></View>)}</View>
      <View style={s.seatRow}>{[6, 7, 8, 9].map((i) => <View key={i} style={{ flex: 1, aspectRatio: 1 }}><Seat i={i} /></View>)}</View>
    </View>
  );
  return (
    <View style={[s.seatWrap, { flexDirection: 'row' }]}>
      <View style={{ flex: 1 }}><Seat i={0} big /></View>
      <View style={{ flex: 1, gap: 6 }}>
        {[[1, 2], [3, 4], [5, 6], [7, 8]].map((r) => <View key={r[0]} style={[s.seatRow, { flex: 1 }]}>{r.map((i) => <View key={i} style={{ flex: 1 }}><Seat i={i} /></View>)}</View>)}
      </View>
    </View>
  );
}

function LayoutThumb({ k }: { k: Exclude<Layout, 'fullscreen'> }) {
  const b = (on?: boolean) => [s.tb, { backgroundColor: on ? 'rgba(255,165,0,0.7)' : 'rgba(255,255,255,0.2)' }];
  if (k === 'seats') return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', gap: 2 }}><View style={[b(true), { flex: 1, aspectRatio: 1 }]} /><View style={[b(), { flex: 1, aspectRatio: 1 }]} /></View>
      {[0, 1].map((r) => <View key={r} style={{ flexDirection: 'row', gap: 2 }}>{[0, 1, 2, 3].map((i) => <View key={i} style={[b(), { flex: 1, aspectRatio: 1 }]} />)}</View>)}
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 2, aspectRatio: 1 }}>
      <View style={[b(true), { flex: 1 }]} />
      <View style={{ flex: 1, gap: 2 }}>{[0, 1, 2, 3].map((r) => <View key={r} style={{ flex: 1, flexDirection: 'row', gap: 2 }}><View style={[b(), { flex: 1 }]} /><View style={[b(), { flex: 1 }]} /></View>)}</View>
    </View>
  );
}

function GoLive({ onCreated, onClose }: { onCreated: (r: LiveRoom) => void; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('Music');
  const [cover, setCover] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'video' | 'audio'>('video');
  const [layout, setLayout] = useState<Layout>('fullscreen');
  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] });
    if (!r.canceled) setCover(r.assets[0].uri);
  };
  const go = async () => {
    if (!cover) return notify('Add a cover photo', 'Viewers see it in the Live list.');
    setBusy(true);
    try { onCreated(await createLiveRoom(title.trim() || `${cat} live`, cat, cover, mode, layout)); } catch (e) { notify('Could not start live', (e as Error).message); }
    setBusy(false);
  };
  const Opt = ({ on, label, desc, onPress }: { on: boolean; label: string; desc: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={[s.opt, on && s.optOn]}><Text style={s.optT}>{label}</Text><Text style={s.optD}>{desc}</Text></Pressable>
  );
  return (
    <View style={s.page}>
      <View style={s.pageHead}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={s.closeBtn}><Icon name="x" size={16} /></Pressable>
        <Text style={s.host}>Go Live</Text>
        <View style={{ width: 32 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <View>
          <Text style={s.lbl}>Cover photo · 1:1</Text>
          <Pressable accessibilityLabel="Pick cover photo" onPress={() => void pick()} style={s.coverBox}>
            {cover ? <Image source={{ uri: cover }} style={{ width: '100%', height: '100%' }} /> : (
              <View style={{ alignItems: 'center', gap: 8 }}><Icon name="image" size={32} color={colors.primary} /><Text style={s.optD}>Pick a cover from your gallery</Text></View>
            )}
          </Pressable>
        </View>
        <TextInput value={title} onChangeText={setTitle} placeholder="Live title (optional)" maxLength={120} placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <View>
          <Text style={s.lbl}>Stream type</Text>
          <View style={s.two}>
            <Opt on={mode === 'video'} label="Video live" desc="Camera stream" onPress={() => setMode('video')} />
            <Opt on={mode === 'audio'} label="Audio live" desc="Voice only" onPress={() => setMode('audio')} />
          </View>
        </View>
        <View>
          <Text style={s.lbl}>Room layout</Text>
          <View style={s.two}>
            <Opt on={layout === 'fullscreen'} label="Fullscreen" desc="Classic live view" onPress={() => setLayout('fullscreen')} />
            <Opt on={layout !== 'fullscreen'} label="Seats" desc="Choose a seat layout" onPress={() => setLayout(layout === 'seats2' ? 'seats2' : 'seats')} />
          </View>
          {layout !== 'fullscreen' && (
            <View style={[s.two, { marginTop: 8 }]}>
              {(['seats', 'seats2'] as const).map((k, i) => (
                <Pressable key={k} accessibilityLabel={`Layout ${i + 1}`} onPress={() => setLayout(k)} style={[s.opt, { padding: 8 }, layout === k && s.optOn]}>
                  <LayoutThumb k={k} /><Text style={[s.optT, { fontSize: 12, marginTop: 6 }]}>Layout {i + 1}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {CATEGORIES.slice(1).map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[s.cat, cat === c && { backgroundColor: colors.primary }]}><Text style={[s.catT, cat === c && { color: '#000' }]}>{c}</Text></Pressable>
          ))}
        </ScrollView>
        <Pressable disabled={busy} onPress={() => void go()} style={[s.primary, busy && { opacity: 0.6 }]}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.gamesT}>Go Live</Text>}</Pressable>
      </ScrollView>
    </View>
  );
}

export function LiveScreen({ autoCreate }: { autoCreate?: boolean }) {
  const [open, setOpen] = useState<LiveRoom | null>(null);
  const [rooms, setRooms] = useState<LiveRoom[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(!!autoCreate);
  const [me, setMe] = useState<string>();
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id)); }, []);
  const load = useCallback(async () => {
    try { setRooms(await fetchLiveRooms('All')); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (open) return <Room room={open} mine={open.host_id === me} onClose={() => { setOpen(null); void load(); }} />;
  if (creating) return <GoLive onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); setOpen(r); }} />;
  const list = (rooms ?? []).filter((r) => `${r.title} ${hostName(r)} ${r.host?.username ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const [featured, ...rest] = list;
  const Cover = ({ r }: { r: LiveRoom }) => r.cover_url ? <Image source={{ uri: r.cover_url }} style={s.poster} /> : <View style={[s.poster, { backgroundColor: '#222' }]} />;
  return (
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 56, paddingBottom: 110 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF3B30' }} />
        <Text style={s.h2}>Live <Text style={{ color: colors.primary }}>now</Text></Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setCreating(true)} style={[s.cat, s.goLive, { backgroundColor: '#FF3B30' }]}><Icon name="radio" size={14} /><Text style={s.catT}>Go Live</Text></Pressable>
      </View>
      <TextInput value={q} onChangeText={setQ} placeholder="Search live rooms…" placeholderTextColor="rgba(255,255,255,0.35)" style={s.search} />
      {rooms === null && !err ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} /> : featured ? (
        <>
          <Pressable testID="live-featured" onPress={() => setOpen(featured)} style={[s.tile, { borderRadius: 24, marginBottom: 16, aspectRatio: 1 }]}>
            <Cover r={featured} /><View style={s.shade} />
            <Text style={s.live}>LIVE</Text>
            <View style={s.meta}><Text style={[s.host, { fontSize: 15 }]}>{hostName(featured)}</Text><Text style={s.catLbl}>{featured.category}</Text></View>
          </Pressable>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {rest.map((r) => (
              <Pressable key={r.id} onPress={() => setOpen(r)} style={[s.tile, { width: '47.5%', aspectRatio: 1, borderRadius: 16 }]}>
                <Cover r={r} /><View style={s.shade} />
                <Text style={s.live}>LIVE</Text>
                <View style={[s.meta, { left: 8, bottom: 8 }]}><Text style={[s.host, { fontSize: 12 }]} numberOfLines={2}>{hostName(r)}</Text><Text style={[s.catLbl, { fontSize: 10 }]}>{r.category}</Text></View>
              </Pressable>
            ))}
          </View>
        </>
      ) : (
        <View style={s.empty}><Text style={[s.host, { fontSize: 14 }]}>{err || 'No live rooms found'}</Text><Text style={s.sub}>{q ? 'Try a different search.' : 'Tap Go Live to start one.'}</Text></View>
      )}
    </ScrollView>
  );
}

export function LegacyLiveList() {
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState<LiveRoom | null>(null);
  const [rooms, setRooms] = useState<LiveRoom[] | null>(null);
  const [err, setErr] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [me, setMe] = useState<string>();

  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id)); }, []);
  const load = useCallback(async () => {
    try { setRooms(await fetchLiveRooms(cat)); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, [cat]);
  useEffect(() => { setRooms(null); void load(); }, [load]);

  if (open) return <Room room={open} mine={open.host_id === me} onClose={() => { setOpen(null); void load(); }} />;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.cats}>
          {CATEGORIES.map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[s.cat, cat === c && { backgroundColor: colors.primary }]}>
              <Text style={[s.catT, cat === c && { color: '#000' }]}>{c}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable onPress={() => setCreating(true)} style={[s.cat, s.goLive, { backgroundColor: '#E53935', marginRight: 10 }]}><Icon name="radio" size={14} /><Text style={s.catT}>Go Live</Text></Pressable>
      </View>
      {rooms === null && !err ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} /> : (
        <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} data={rooms ?? []} numColumns={2} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 8 }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Text style={[s.sub, { textAlign: 'center', marginTop: 40 }]}>{err || 'No one is live right now'}</Text>}
          renderItem={({ item }) => (
            <Pressable style={s.card} onPress={() => setOpen(item)}>
              {item.cover_url ? <Image source={{ uri: item.cover_url }} style={s.poster} /> : <View style={[s.poster, { backgroundColor: '#222' }]} />}
              <Text style={s.live}>LIVE</Text>
              <View style={s.cardMeta}><Text style={s.host} numberOfLines={1}>{hostName(item)}</Text><Text style={s.sub} numberOfLines={2}>{item.title}</Text></View>
            </Pressable>
          )} />
      )}
      {creating && <GoLive onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); setOpen(r); }} />}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  pageHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  lbl: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700', marginBottom: 8 },
  coverBox: { width: '100%', aspectRatio: 1, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,165,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  two: { flexDirection: 'row', gap: 8 },
  opt: { flex: 1, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.05)', padding: 12 },
  optOn: { borderColor: colors.primary, backgroundColor: 'rgba(255,165,0,0.1)' },
  optT: { color: '#fff', fontWeight: '700', fontSize: 14 },
  optD: { color: 'rgba(255,255,255,0.5)', fontSize: 11 },
  tb: { borderRadius: 2 },
  seatWrap: { marginHorizontal: 14, marginTop: 12, gap: 6 },
  seatRow: { flexDirection: 'row', gap: 6 },
  seat: { flex: 1, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', gap: 2 },
  seatN: { color: 'rgba(255,255,255,0.6)', fontSize: 10, fontWeight: '700' },
  h2: { color: '#fff', fontSize: 24, fontWeight: '900' },
  search: { height: 44, borderRadius: 99, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.05)', color: '#fff', paddingHorizontal: 18, marginBottom: 20 },
  tile: { overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#1a1a1a' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.3)' },
  meta: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  catLbl: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: 2 },
  empty: { height: 192, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center', gap: 6 },
  cats: { padding: 10, gap: 8 },
  cat: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  catT: { color: '#fff', fontWeight: '700' },
  goLive: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  card: { flex: 1 / 2, margin: 4, borderRadius: 14, overflow: 'hidden', height: 240 },
  poster: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  live: { margin: 8, alignSelf: 'flex-start', backgroundColor: '#E53935', color: '#fff', fontSize: 11, fontWeight: '800', paddingHorizontal: 6, borderRadius: 4 },
  cardMeta: { marginTop: 'auto', padding: 8, backgroundColor: 'rgba(0,0,0,0.45)' },
  host: { color: '#fff', fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  roomHead: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, padding: 6, borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.45)' },
  av: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avT: { fontWeight: '900' },
  x: { color: '#fff', fontSize: 20, paddingHorizontal: 8 },
  roomTitle: { color: '#fff', marginHorizontal: 14, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 4 },
  gamesBtn: { position: 'absolute', bottom: 20, right: 16, backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 18, paddingVertical: 10 },
  endBtn: { position: 'absolute', bottom: 20, left: 16, backgroundColor: '#E53935', borderRadius: 99, paddingHorizontal: 18, paddingVertical: 10 },
  endT: { color: '#fff', fontWeight: '900' },
  events: { position: 'absolute', left: 14, bottom: 130, gap: 2 },
  stickers: { position: 'absolute', left: 14, bottom: 72, flexDirection: 'row', gap: 10 },
  gamesT: { color: '#000', fontWeight: '900' },
  sheet: { backgroundColor: '#161616', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetT: { color: '#fff', fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  game: { width: '33.33%', alignItems: 'center', paddingVertical: 10 },
  gName: { color: '#fff', fontSize: 12, fontWeight: '700' },
  soon: { color: colors.primary, fontSize: 9, fontWeight: '800', backgroundColor: 'rgba(255,165,0,0.2)', paddingHorizontal: 5, borderRadius: 99 },
  input: { backgroundColor: '#222', color: '#fff', borderRadius: 12, padding: 12 },
  link: { color: colors.primary, fontWeight: '800' },
  primary: { backgroundColor: colors.primary, borderRadius: 99, padding: 13, alignItems: 'center' },
});
