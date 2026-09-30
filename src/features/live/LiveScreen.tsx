import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createLiveRoom, endLiveRoom, fetchLiveEvents, fetchLiveRooms, sendSticker, type LiveEvent, type LiveRoom } from '../../lib/api';
import { GiftSheet } from '../social/Sheets';

import { supabase } from '../../lib/supabase';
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
      <Text style={[s.sub, { margin: 14 }]}>Video streaming is not connected yet.</Text>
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

function GoLive({ onCreated, onClose }: { onCreated: (r: LiveRoom) => void; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('Talk');
  const [cover, setCover] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'video' | 'audio'>('video');
  const [layout, setLayout] = useState<'fullscreen' | 'seats' | 'seats2'>('fullscreen');
  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!r.canceled) setCover(r.assets[0].uri);
  };
  const go = async () => {
    if (!title.trim()) return Alert.alert('Enter a title');
    setBusy(true);
    try { onCreated(await createLiveRoom(title, cat, cover, mode, layout)); } catch (e) { Alert.alert('Error', (e as Error).message); }
    setBusy(false);
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={onClose} />
      <View style={[s.sheet, { gap: 10 }]}>
        <Text style={s.sheetT}>Go Live</Text>
        <TextInput value={title} onChangeText={setTitle} placeholder="Title" maxLength={120} placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} horizontal contentContainerStyle={{ gap: 8 }}>
          {CATEGORIES.slice(1).map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[s.cat, cat === c && { backgroundColor: colors.primary }]}><Text style={[s.catT, cat === c && { color: '#000' }]}>{c}</Text></Pressable>
          ))}
        </ScrollView>
        <Text style={s.link}>Stream type</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['video', 'Video', 'video'], ['audio', 'Audio', 'mic']] as const).map(([k, l, ic]) => (
            <Pressable key={k} onPress={() => setMode(k)} style={[s.cat, { flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center' }, mode === k && { backgroundColor: colors.primary }]}>
              <Icon name={ic} size={16} color={mode === k ? '#000' : '#fff'} /><Text style={[s.catT, mode === k && { color: '#000' }]}>{l}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={s.link}>Layout</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['fullscreen', 'Full screen'], ['seats', '4 seats'], ['seats2', '9 seats']] as const).map(([k, l]) => (
            <Pressable key={k} onPress={() => setLayout(k)} style={[s.cat, { flex: 1, alignItems: 'center' }, layout === k && { backgroundColor: colors.primary }]}>
              <Text style={[s.catT, layout === k && { color: '#000' }]}>{l}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => void pick()}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon name={cover ? 'check' : 'image'} size={18} color={colors.primary} /><Text style={s.link}>{cover ? 'Cover selected' : 'Cover image (optional)'}</Text></View></Pressable>
        <Pressable disabled={busy} onPress={() => void go()} style={s.primary}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.gamesT}>Start</Text>}</Pressable>
      </View>
    </Modal>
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
      {creating && <GoLive onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); setOpen(r); }} />}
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
