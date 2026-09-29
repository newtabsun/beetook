import { useState } from 'react';
import { Dimensions, FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatNum, type Video } from '../../data/mock';
import { colors } from '../../theme';

function Slides({ images }: { images: string[] }) {
  return (
    <FlatList horizontal pagingEnabled data={images} keyExtractor={(u, i) => u + i}
      renderItem={({ item }) => <Image source={{ uri: item }} style={{ width: Dimensions.get('window').width, height: '100%' }} resizeMode="cover" />} />
  );
}

function Card({ v, height }: { v: Video; height: number }) {
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const actions = [
    { icon: liked ? '❤️' : '🤍', n: v.likes + (liked ? 1 : 0), on: () => setLiked(!liked) },
    { icon: '💬', n: v.comments.length, on: () => setShowComments(true) },
    { icon: saved ? '🔖' : '📑', n: v.saves + (saved ? 1 : 0), on: () => setSaved(!saved) },
    { icon: '↗️', n: v.shares, on: () => undefined },
  ];
  return (
    <View style={{ height }}>
      {v.images?.length ? <Slides images={v.images} /> : <Image source={v.poster} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      <View style={s.shade} pointerEvents="none" />
      <View style={s.rail}>
        <View style={[s.avatar, { backgroundColor: v.avatarColor }]}><Text style={s.avatarT}>{v.user[0]}</Text></View>
        {actions.map((a, i) => (
          <Pressable key={i} onPress={a.on} style={s.act}><Text style={s.actI}>{a.icon}</Text><Text style={s.actN}>{formatNum(a.n)}</Text></Pressable>
        ))}
      </View>
      <View style={s.meta}>
        <Text style={s.user}>{v.handle}{v.verified ? ' ✔️' : ''}</Text>
        <Text style={s.cap}>{v.caption}</Text>
        <Text style={s.tags}>{v.tags.join(' ')}</Text>
        <Text style={s.music}>♪ {v.music} · {v.views} views</Text>
      </View>
      <Modal visible={showComments} transparent animationType="slide" onRequestClose={() => setShowComments(false)}>
        <Pressable style={s.backdrop} onPress={() => setShowComments(false)} />
        <View style={s.sheet}>
          <Text style={s.sheetT}>{v.comments.length} comments</Text>
          {v.comments.map((c) => (
            <View key={c.id} style={s.cRow}><Text style={s.cUser}>{c.user} · {c.time}</Text><Text style={s.cText}>{c.text}</Text></View>
          ))}
        </View>
      </Modal>
    </View>
  );
}

export function FeedScreen({ items }: { items: Video[] }) {
  const [h, setH] = useState(0);
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      {h > 0 && (
        <FlatList data={items} keyExtractor={(v) => v.id} pagingEnabled showsVerticalScrollIndicator={false}
          renderItem={({ item }) => <Card v={item} height={h} />}
          getItemLayout={(_, i) => ({ length: h, offset: h * i, index: i })} />
      )}
      <View style={s.top} pointerEvents="none"><Text style={s.topT}>Following   <Text style={{ color: colors.primary }}>For You</Text></Text></View>
    </View>
  );
}

const s = StyleSheet.create({
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.25)' },
  top: { position: 'absolute', top: 10, left: 0, right: 0, alignItems: 'center' },
  topT: { color: '#fff', fontWeight: '800', fontSize: 16 },
  rail: { position: 'absolute', right: 10, bottom: 90, alignItems: 'center', gap: 14 },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  avatarT: { color: '#000', fontWeight: '900', fontSize: 18 },
  act: { alignItems: 'center' },
  actI: { fontSize: 28 },
  actN: { color: '#fff', fontSize: 12, fontWeight: '700' },
  meta: { position: 'absolute', left: 12, right: 80, bottom: 18, gap: 4 },
  user: { color: '#fff', fontWeight: '900', fontSize: 15 },
  cap: { color: '#fff', fontSize: 14 },
  tags: { color: colors.primary, fontWeight: '700' },
  music: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#161616', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '60%' },
  sheetT: { color: '#fff', fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  cRow: { paddingVertical: 8 },
  cUser: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  cText: { color: '#fff' },
});
