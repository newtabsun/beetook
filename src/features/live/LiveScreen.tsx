import { useState } from 'react';
import { Alert, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatNum, LIVE_GAMES, liveCategories, liveRooms, type LiveRoom } from '../../data/mock';
import { colors } from '../../theme';
import { CarRacingScreen } from '../games/CarRacingScreen';

function Room({ room, onClose }: { room: LiveRoom; onClose: () => void }) {
  const [games, setGames] = useState(false);
  const [racing, setRacing] = useState(false);
  if (racing) return <CarRacingScreen onClose={() => setRacing(false)} />;
  return (
    <View style={{ flex: 1 }}>
      <Image source={room.poster} style={StyleSheet.absoluteFill} />
      <View style={s.roomHead}>
        <View style={[s.av, { backgroundColor: room.avatarColor }]}><Text style={s.avT}>{room.host[0]}</Text></View>
        <View style={{ flex: 1 }}><Text style={s.host}>{room.host}</Text><Text style={s.sub}>👁 {formatNum(room.viewers)}</Text></View>
        <Pressable onPress={onClose} hitSlop={10}><Text style={s.x}>✕</Text></Pressable>
      </View>
      <Text style={s.roomTitle}>{room.title}</Text>
      <Pressable onPress={() => setGames(true)} style={s.gamesBtn}><Text style={s.gamesT}>🎮 Games</Text></Pressable>
      <Modal visible={games} transparent animationType="slide" onRequestClose={() => setGames(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => setGames(false)} />
        <View style={s.sheet}>
          <Text style={s.sheetT}>Live games</Text>
          <View style={s.grid}>
            {LIVE_GAMES.map((g) => (
              <Pressable key={g.name} style={s.game} onPress={() => {
                if (g.name === 'Car Racing') { setGames(false); setRacing(true); } else Alert.alert(`${g.name} — Coming soon`);
              }}>
                <Text style={{ fontSize: 30 }}>{g.icon}</Text>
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

export function LiveScreen() {
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState<LiveRoom | null>(null);
  if (open) return <Room room={open} onClose={() => setOpen(null)} />;
  const rooms = liveRooms.filter((r) => cat === 'All' || r.category === cat);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.cats}>
        {liveCategories.map((c) => (
          <Pressable key={c} onPress={() => setCat(c)} style={[s.cat, cat === c && { backgroundColor: colors.primary }]}>
            <Text style={[s.catT, cat === c && { color: '#000' }]}>{c}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <FlatList data={rooms} numColumns={2} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 8 }}
        ListEmptyComponent={<Text style={[s.sub, { textAlign: 'center', marginTop: 40 }]}>No live rooms</Text>}
        renderItem={({ item }) => (
          <Pressable style={s.card} onPress={() => setOpen(item)}>
            <Image source={item.poster} style={s.poster} />
            <Text style={s.live}>● LIVE · {formatNum(item.viewers)}</Text>
            <View style={s.cardMeta}><Text style={s.host} numberOfLines={1}>{item.host}</Text><Text style={s.sub} numberOfLines={2}>{item.title}</Text></View>
          </Pressable>
        )} />
    </View>
  );
}

const s = StyleSheet.create({
  cats: { padding: 10, gap: 8 },
  cat: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  catT: { color: '#fff', fontWeight: '700' },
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
  gamesT: { color: '#000', fontWeight: '900' },
  sheet: { backgroundColor: '#161616', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetT: { color: '#fff', fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  game: { width: '33.33%', alignItems: 'center', paddingVertical: 10 },
  gName: { color: '#fff', fontSize: 12, fontWeight: '700' },
  soon: { color: colors.primary, fontSize: 9, fontWeight: '800', backgroundColor: 'rgba(255,165,0,0.2)', paddingHorizontal: 5, borderRadius: 99 },
});
