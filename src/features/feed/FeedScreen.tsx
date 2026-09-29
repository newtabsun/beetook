import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Share, FlatList, Image, Modal, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { addComment, fetchComments, fetchFeed, formatNum, recordShare, recordView, soundOf, toggleReaction, type Comment, type Post } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { BoostSheet, PostOptions } from '../social/Sheets';
import { colors } from '../../theme';
import { PostMedia } from '../editor/PostMedia';

function Comments({ post, onClose, onAdded }: { post: Post; onClose: () => void; onAdded: () => void }) {
  const [list, setList] = useState<Comment[] | null>(null);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchComments(post.id).then(setList).catch((e: Error) => setErr(e.message)), [post.id]);
  useEffect(() => { void load(); }, [load]);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try { await addComment(post.id, text); setText(''); onAdded(); await load(); } catch (e) { Alert.alert('ስህተት', (e as Error).message); }
    setBusy(false);
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <Text style={s.sheetT}>አስተያየቶች</Text>
        {!list && !err && <ActivityIndicator color={colors.primary} />}
        {!!err && <Text style={s.err}>{err}</Text>}
        <FlatList data={list ?? []} keyExtractor={(c) => c.id} style={{ maxHeight: 320 }}
          ListEmptyComponent={list ? <Text style={s.cUser}>እስካሁን አስተያየት የለም</Text> : null}
          renderItem={({ item: c }) => (
            <View style={s.cRow}><Text style={s.cUser}>@{c.author?.username ?? 'user'} · {new Date(c.created_at).toLocaleDateString()}</Text><Text style={s.cText}>{c.body}</Text></View>
          )} />
        <View style={s.cInputRow}>
          <TextInput value={text} onChangeText={setText} placeholder="አስተያየት ይጻፉ…" placeholderTextColor="rgba(255,255,255,0.4)" style={s.cInput} maxLength={500} />
          <Pressable disabled={busy} onPress={() => void send()}><Text style={s.send}>{busy ? '…' : 'ላክ'}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const Card = memo(function Card({ p, height, onUser, onSound, me }: { p: Post; height: number; onUser: (id: string) => void; onSound: (s: string) => void; me?: string }) {
  const [opts, setOpts] = useState(false);
  const [boost, setBoost] = useState(false);
  const [shares, setShares] = useState(p.share_count ?? 0);
  useEffect(() => { recordView(p.id).catch(() => undefined); }, [p.id]);
  const share = async () => {
    try { await Share.share({ message: `${p.caption}\n${p.media_urls[0] ?? ''}` }); setShares((n) => n + 1); await recordShare(p.id); }
    catch (e) { setShares((n) => n - 1); Alert.alert('ስህተት', (e as Error).message); }
  };
  const [liked, setLiked] = useState(!!p.liked);
  const [saved, setSaved] = useState(!!p.saved);
  const [likes, setLikes] = useState(p.like_count);
  const [saves, setSaves] = useState(p.save_count);
  const [comments, setComments] = useState(p.comment_count);
  const [open, setOpen] = useState(false);
  const width = Dimensions.get('window').width;

  const react = async (kind: 'like' | 'save') => {
    const on = kind === 'like' ? !liked : !saved;
    const setOn = kind === 'like' ? setLiked : setSaved;
    const setN = kind === 'like' ? setLikes : setSaves;
    setOn(on); setN((n) => n + (on ? 1 : -1));
    try { await toggleReaction(kind, p.id, on); } catch (e) {
      setOn(!on); setN((n) => n + (on ? -1 : 1)); Alert.alert('ስህተት', (e as Error).message);
    }
  };
  const name = p.author?.display_name || p.author?.username || 'user';
  return (
    <View style={{ height }}>
      {p.kind === 'photos'
        ? <FlatList horizontal pagingEnabled data={p.media_urls} keyExtractor={(u, i) => u + i} showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => <Image source={{ uri: item }} style={{ width, height }} resizeMode="cover" />} />
        : <PostMedia kind="video" sources={p.media_urls} edit={p.edit ?? undefined} width={width} height={height} />}
      <View style={s.shade} pointerEvents="none" />
      <View style={s.rail}>
        <Pressable onPress={() => onUser(p.user_id)}>{p.author?.avatar_url ? <Image source={{ uri: p.author.avatar_url }} style={s.avatar} />
          : <View style={[s.avatar, { backgroundColor: colors.primary }]}><Text style={s.avatarT}>{name[0]?.toUpperCase()}</Text></View>}</Pressable>
        <Pressable onPress={() => void react('like')} style={s.act}><Text style={s.actI}>{liked ? '❤️' : '🤍'}</Text><Text style={s.actN}>{formatNum(likes)}</Text></Pressable>
        <Pressable onPress={() => setOpen(true)} style={s.act}><Text style={s.actI}>💬</Text><Text style={s.actN}>{formatNum(comments)}</Text></Pressable>
        <Pressable onPress={() => void react('save')} style={s.act}><Text style={s.actI}>{saved ? '🔖' : '📑'}</Text><Text style={s.actN}>{formatNum(saves)}</Text></Pressable>
        <Pressable onPress={() => void share()} style={s.act}><Text style={s.actI}>↗️</Text><Text style={s.actN}>{formatNum(shares)}</Text></Pressable>
        <View style={s.act}><Text style={s.actI}>👁️</Text><Text style={s.actN}>{formatNum(p.view_count ?? 0)}</Text></View>
        <Pressable testID="post-options" onPress={() => setOpts(true)} style={s.act}><Text style={s.actI}>⋯</Text></Pressable>
      </View>
      <View style={s.meta}>
        <Text style={s.user} onPress={() => onUser(p.user_id)}>@{p.author?.username ?? 'user'}</Text>
        <Text style={s.cap}>{p.caption}</Text>
        <Text style={s.cap} onPress={() => onSound(soundOf(p))}>🎵 {soundOf(p)}</Text>
      </View>
      {open && <Comments post={p} onClose={() => setOpen(false)} onAdded={() => setComments((n) => n + 1)} />}
      {opts && <PostOptions post={p} isMine={p.user_id === me} onClose={() => setOpts(false)} onBoost={() => { setOpts(false); setBoost(true); }} onSound={() => { setOpts(false); onSound(soundOf(p)); }} />}
      {boost && <BoostSheet post={p} onClose={() => setBoost(false)} />}
    </View>
  );
});

export function FeedScreen({ onUser, onSound }: { onUser: (id: string) => void; onSound: (s: string) => void }) {
  const [me, setMe] = useState<string>();
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id)); }, []);
  const [h, setH] = useState(0);
  const [items, setItems] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async (reset: boolean) => {
    try {
      const page = await fetchFeed(reset ? undefined : items[items.length - 1]?.publish_at);
      setItems((prev) => (reset ? page : [...prev, ...page.filter((x) => !prev.some((y) => y.id === x.id))]));
      setMore(page.length > 0); setErr('');
    } catch (e) { setErr((e as Error).message); }
  }, [items]);

  useEffect(() => { void load(true).finally(() => setLoading(false)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => { setRefreshing(true); await load(true); setRefreshing(false); };

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      {loading ? <View style={s.center}><ActivityIndicator size="large" color={colors.primary} /></View>
        : err && !items.length ? (
          <View style={s.center}><Text style={s.err}>{err}</Text><Pressable style={s.retry} onPress={() => { setLoading(true); void load(true).finally(() => setLoading(false)); }}><Text style={s.retryT}>እንደገና ሞክር</Text></Pressable></View>
        ) : h > 0 && (
          <FlatList data={items} keyExtractor={(v) => v.id} pagingEnabled showsVerticalScrollIndicator={false}
            renderItem={({ item }) => <Card p={item} height={h} onUser={onUser} onSound={onSound} me={me} />}
            getItemLayout={(_, i) => ({ length: h, offset: h * i, index: i })}
            windowSize={3} initialNumToRender={2} maxToRenderPerBatch={2} removeClippedSubviews
            onEndReachedThreshold={1.5} onEndReached={() => { if (more && !refreshing) void load(false); }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
            ListEmptyComponent={<View style={[s.center, { height: h }]}><Text style={s.cText}>እስካሁን ልጥፍ የለም — የመጀመሪያው ይሁኑ! ＋</Text></View>} />
        )}
      <View style={s.top} pointerEvents="none"><Text style={s.topT}><Text style={{ color: colors.primary }}>For You</Text></Text></View>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  err: { color: '#E53935', textAlign: 'center' },
  retry: { backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 18, paddingVertical: 10 },
  retryT: { color: '#000', fontWeight: '900' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.2)' },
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
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#161616', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 8 },
  sheetT: { color: '#fff', fontWeight: '800', textAlign: 'center' },
  cRow: { paddingVertical: 8 },
  cUser: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  cText: { color: '#fff' },
  cInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cInput: { flex: 1, backgroundColor: '#222', color: '#fff', borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8 },
  send: { color: colors.primary, fontWeight: '900' },
});
