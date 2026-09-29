import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SocialIcon } from '../../components/SocialIcon';
import { fetchMyPosts, fetchMyProfile, fetchReactedPosts, updateProfile, uploadMedia, type Post, type Profile } from '../../lib/api';

type PTab = 'videos' | 'private' | 'saved' | 'liked';
const PTABS: [PTab, string][] = [['videos', 'Videos'], ['private', 'Private'], ['saved', 'Saved'], ['liked', 'Liked']];
const EMPTY: Record<PTab, string> = {
  videos: 'No videos yet.', private: 'Private videos (drafts) appear here.',
  saved: 'Videos you save from the feed appear here — private to you.', liked: 'Videos you like appear here — private to you.',
};
import { colors, radius } from '../../theme';
import { Stats } from './UserProfileScreen';

const SOCIALS = [
  { id: 'telegram', label: 'Telegram' }, { id: 'tiktok', label: 'TikTok' }, { id: 'facebook', label: 'Facebook' },
  { id: 'youtube', label: 'YouTube' }, { id: 'instagram', label: 'Instagram' }, { id: 'x', label: 'X' },
] as const;

export function ProfileScreen({ onOpenNotes, onOpen }: { onOpenNotes: () => void; onOpen: (id: 'wallet' | 'groups' | 'market' | 'auth') => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<PTab>('videos');
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => { fetchMyProfile().then(setP).catch((e: Error) => setErr(e.message)); }, []);
  useEffect(() => {
    setPosts(null);
    const q = tab === 'videos' ? fetchMyPosts('published') : tab === 'private' ? fetchMyPosts('draft') : fetchReactedPosts(tab === 'liked' ? 'like' : 'save');
    q.then(setPosts).catch(() => setPosts([]));
  }, [tab]);

  const pickAvatar = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (r.canceled) return;
    setBusy(true);
    try { const url = await uploadMedia(r.assets[0].uri, 'photo'); await updateProfile({ avatar_url: url }); setP((x) => x && { ...x, avatar_url: url }); }
    catch (e) { Alert.alert('Error', (e as Error).message); }
    setBusy(false);
  };
  const save = async () => {
    if (!draft) return;
    const username = (draft.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) return Alert.alert('Username must be 3-30 characters (a-z, 0-9, _ .)');
    setBusy(true);
    try {
      const patch = { username, display_name: draft.display_name?.trim() || null, bio: draft.bio.slice(0, 300), links: draft.links };
      await updateProfile(patch); setP({ ...draft, ...patch }); setEditing(false);
    } catch (e) { Alert.alert('Error', (e as Error).message.includes('duplicate') ? 'This username is taken' : (e as Error).message); }
    setBusy(false);
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <View style={s.bar}>
        <Pressable testID="hdr-wallet" onPress={() => onOpen('wallet')}><Text style={s.barI}>🪙</Text></Pressable>
        <Text style={s.barT}>{p?.username ? `@${p.username}` : 'Profile'}</Text>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <Pressable onPress={() => onOpen('groups')}><Text style={s.barI}>👥</Text></Pressable>
          <Pressable onPress={() => onOpen('market')}><Text style={s.barI}>🛍️</Text></Pressable>
          <Pressable onPress={() => onOpen('auth')}><Text style={s.barI}>⚙️</Text></Pressable>
        </View>
      </View>
      {!p && !err && <ActivityIndicator color={colors.primary} />}
      {!!err && <Text style={{ color: '#E53935' }}>{err}</Text>}
      {p && !editing && (
        <View style={s.card}>
          <Pressable onPress={() => void pickAvatar()} disabled={busy}>
            {p.avatar_url ? <Image source={{ uri: p.avatar_url }} style={s.avatar} /> : <View style={[s.avatar, { backgroundColor: colors.primary }]}><Text style={s.avT}>{(p.display_name || p.username || '?')[0].toUpperCase()}</Text></View>}
            {busy && <ActivityIndicator style={StyleSheet.absoluteFill} color="#fff" />}
          </Pressable>
          <Text style={s.name}>{p.display_name || p.username}</Text>
          <Text style={s.muted}>@{p.username}</Text>
          <Stats p={p} />
          {!!p.bio && <Text style={s.itemText}>{p.bio}</Text>}
          <View style={s.grid}>
            {SOCIALS.filter((x) => p.links?.[x.id]).map((x) => (
              <Pressable key={x.id} style={s.social} onPress={() => void Linking.openURL(p.links[x.id]).catch(() => Alert.alert('Could not open link'))}>
                <SocialIcon id={x.id} label={x.label} /><Text style={s.socialText}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={s.btn} onPress={() => { setDraft({ ...p, links: { ...(p.links ?? {}) } }); setEditing(true); }}><Text style={s.btnT}>Edit profile</Text></Pressable>
        </View>
      )}
      {editing && draft && (
        <View style={s.card}>
          <TextInput style={s.input} value={draft.username ?? ''} onChangeText={(v) => setDraft({ ...draft, username: v })} placeholder="username" autoCapitalize="none" placeholderTextColor="#777" />
          <TextInput style={s.input} value={draft.display_name ?? ''} onChangeText={(v) => setDraft({ ...draft, display_name: v })} placeholder="Name" placeholderTextColor="#777" />
          <TextInput style={[s.input, { minHeight: 70 }]} multiline value={draft.bio} onChangeText={(v) => setDraft({ ...draft, bio: v })} placeholder="Bio" maxLength={300} placeholderTextColor="#777" />
          {SOCIALS.map((x) => (
            <TextInput key={x.id} style={s.input} autoCapitalize="none" value={draft.links[x.id] ?? ''} placeholder={`${x.label} link (https://…)`} placeholderTextColor="#777"
              onChangeText={(v) => setDraft({ ...draft, links: { ...draft.links, [x.id]: v.trim() } })} />
          ))}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable style={[s.outline, { flex: 1 }]} onPress={() => setEditing(false)}><Text style={s.itemText}>Cancel</Text></Pressable>
            <Pressable style={[s.btn, { flex: 1 }]} disabled={busy} onPress={() => void save()}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>Save</Text>}</Pressable>
          </View>
        </View>
      )}
      {p && !editing && (
        <>
          <Pressable onPress={onOpenNotes} style={s.item}><Text style={s.itemText}>📝  Your note</Text><Text style={s.chev}>›</Text></Pressable>
          <View style={s.tabs}>
            {PTABS.map(([id, l]) => (
              <Pressable key={id} onPress={() => setTab(id)} style={[s.tab, tab === id && s.tabOn]}><Text style={[s.tabT, tab === id && { color: '#fff' }]}>{l}</Text></Pressable>
            ))}
          </View>
          {posts === null ? <ActivityIndicator color={colors.primary} /> : posts.length === 0 ? (
            <Text style={s.muted}>{EMPTY[tab]}</Text>
          ) : (
            <View style={s.pgrid}>
              {posts.map((x) => (
                <View key={x.id} style={s.cell}>
                  {x.media_urls[0] ? <Image source={{ uri: x.media_urls[0] }} style={StyleSheet.absoluteFill} /> : null}
                  <Text style={s.cellT}>▶ {x.view_count ?? 0}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12 },
  card: { borderRadius: radius.md, paddingVertical: 8, gap: 8, alignItems: 'stretch' },
  avatar: { width: 84, height: 84, borderRadius: 42, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  avT: { color: '#000', fontSize: 32, fontWeight: '900' },
  name: { color: colors.foreground, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  muted: { color: colors.mutedForeground, textAlign: 'center' },
  input: { backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 12, padding: 10 },
  btn: { backgroundColor: colors.primary, borderRadius: 99, padding: 12, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
  outline: { borderWidth: 1, borderColor: colors.border, borderRadius: 99, padding: 12, alignItems: 'center' },
  item: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: radius.md, padding: 16, borderWidth: 1, borderColor: colors.border },
  itemText: { color: colors.foreground, fontSize: 15, fontWeight: '600' },
  chev: { color: colors.mutedForeground, fontSize: 18 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  barT: { color: '#fff', fontWeight: '900', fontSize: 16 },
  barI: { fontSize: 20 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  tabOn: { borderBottomWidth: 2, borderColor: colors.primary },
  tabT: { color: 'rgba(255,255,255,0.5)', fontWeight: '800', fontSize: 13 },
  pgrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  cell: { width: '32.6%', aspectRatio: 3 / 4, backgroundColor: '#1a1a1a', justifyContent: 'flex-end', overflow: 'hidden' },
  cellT: { color: '#fff', fontSize: 11, fontWeight: '800', margin: 4, textShadowColor: '#000', textShadowRadius: 3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  social: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  socialText: { color: colors.foreground, fontSize: 11 },
});
