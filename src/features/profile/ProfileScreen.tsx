// Profile — mirrors app/frontend/src/pages/Profile.tsx, backed by Supabase profile/posts data.
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SocialIcon } from '../../components/SocialIcon';
import { Icon, type IconName } from '../../components/Icons';
import { fetchMyPosts, fetchMyProfile, fetchReactedPosts, formatNum, updateProfile, uploadMedia, type Post, type Profile } from '../../lib/api';
import { colors } from '../../theme';

type PTab = 'videos' | 'private' | 'saved' | 'liked';
type Dest = 'wallet' | 'groups' | 'market' | 'auth';
const O = '#FFA500';
const PTABS: [PTab, string, IconName][] = [['videos', 'Videos', 'grid'], ['private', 'Private', 'lock'], ['saved', 'Saved', 'bookmark'], ['liked', 'Liked', 'heart']];
const EMPTY: Record<PTab, [string, string]> = {
  videos: ['No videos yet', 'Videos you post appear here.'],
  private: ['Private videos', 'Only you can see videos you mark as private.'],
  saved: ['Saved videos', 'Videos you save from the feed appear here — private to you.'],
  liked: ['Liked videos', 'Videos you like appear here — private to you.'],
};
const SOCIALS = [
  { id: 'telegram', label: 'Telegram' }, { id: 'tiktok', label: 'TikTok' }, { id: 'facebook', label: 'Facebook' },
  { id: 'youtube', label: 'YouTube' }, { id: 'instagram', label: 'Instagram' }, { id: 'x', label: 'X' },
] as const;

const initials = (n: string) => {
  const parts = n.split(/[\s_.-]+/).filter(Boolean);
  if (!parts.length) return 'BT';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[1][0]).toUpperCase();
};

export function ProfileScreen({ onOpenNotes, onOpen }: { onOpenNotes: () => void; onOpen: (id: Dest) => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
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
    try { const url = await uploadMedia(r.assets[0].uri, 'photo'); setDraft((d) => d && { ...d, avatar_url: url }); }
    catch (e) { Alert.alert('Error', (e as Error).message); }
    setBusy(false);
  };
  const save = async () => {
    if (!draft) return;
    const username = (draft.username ?? '').trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) return Alert.alert('Username must be 3-30 characters (a-z, 0-9, _ .)');
    setBusy(true);
    try {
      const patch = { username, display_name: draft.display_name?.trim() || null, bio: draft.bio.slice(0, 300), links: draft.links, avatar_url: draft.avatar_url };
      await updateProfile(patch); setP({ ...draft, ...patch }); setEditing(false);
    } catch (e) { Alert.alert('Error', (e as Error).message.includes('duplicate') ? 'This username is taken' : (e as Error).message); }
    setBusy(false);
  };
  const openEdit = () => { if (p) { setDraft({ ...p, links: { ...(p.links ?? {}) } }); setEditing(true); } };
  const go = (fn: () => void) => { setMenu(false); fn(); };

  const name = p ? p.display_name || p.username || '' : '';
  const stats = p ? [['Following', p.following_count], ['Followers', p.followers_count], ['Likes', p.likes_count], ['Views', p.views_count]] as const : [];
  const links = p ? SOCIALS.filter((x) => p.links?.[x.id]) : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.bar}>
          <Pressable accessibilityLabel="Edit profile" style={s.hBtn} onPress={openEdit}><Icon name="pencil" size={16} color={O} /></Pressable>
          <Text style={s.barT}>{p?.username ? `@${p.username}` : 'Profile'}</Text>
          <Pressable accessibilityLabel="Menu" style={s.hBtn} onPress={() => setMenu(true)}><Icon name="menu" size={16} color={O} /></Pressable>
        </View>
        {!p && !err && <ActivityIndicator color={O} />}
        {!!err && <Text style={{ color: '#E53935', textAlign: 'center' }}>{err}</Text>}
        {p && (
          <>
            <View style={{ alignItems: 'center' }}>
              <View style={s.avatar}>
                {p.avatar_url ? <Image source={{ uri: p.avatar_url }} style={StyleSheet.absoluteFill} /> : <Text style={s.avT}>{initials(name)}</Text>}
              </View>
              <Text style={s.name}>{name}</Text>
              <Text style={s.handle}>@{p.username}</Text>
              <View style={s.stats}>
                {stats.map(([l, n], i) => (
                  <View key={l} style={[s.stat, i > 0 && s.statDiv]}><Text style={s.statN}>{formatNum(n ?? 0)}</Text><Text style={s.statL}>{l}</Text></View>
                ))}
              </View>
            </View>
            <View style={s.actions}>
              {links.length ? links.slice(0, 3).map((x) => (
                <Pressable key={x.id} style={s.action} onPress={() => void Linking.openURL(p.links[x.id]).catch(() => Alert.alert('Could not open link'))}>
                  <SocialIcon id={x.id} label={x.label} /><Text style={s.actionT}>{x.label}</Text>
                </Pressable>
              )) : (
                <Pressable style={s.action} onPress={openEdit}><Icon name="link" size={16} color={O} /><Text style={s.actionT}>Add links</Text></Pressable>
              )}
            </View>
            {!!p.bio && <Text style={s.bio}>{p.bio}</Text>}
            <View style={s.tabs}>
              {PTABS.map(([id, l, ic]) => {
                const on = tab === id;
                return (
                  <Pressable key={id} accessibilityLabel={l} onPress={() => setTab(id)} style={s.tab}>
                    <Icon name={ic} size={20} color={on ? O : 'rgba(255,255,255,0.4)'} />
                    <Text style={[s.tabT, on && { color: O }]}>{l}</Text>
                    {on && <View style={s.tabLine} />}
                  </Pressable>
                );
              })}
            </View>
            {posts === null ? <ActivityIndicator color={O} style={{ marginTop: 24 }} /> : posts.length === 0 ? (
              <View style={s.empty}>
                <View style={s.emptyI}><Icon name={PTABS.find((t) => t[0] === tab)![2]} size={28} color="rgba(255,255,255,0.4)" /></View>
                <Text style={s.emptyH}>{EMPTY[tab][0]}</Text>
                <Text style={s.emptyS}>{EMPTY[tab][1]}</Text>
              </View>
            ) : (
              <View style={s.pgrid}>
                {posts.map((x) => (
                  <View key={x.id} style={s.cell}>
                    {x.media_urls[0] ? <Image source={{ uri: x.media_urls[0] }} style={StyleSheet.absoluteFill} /> : null}
                    <View style={s.cellV}><Icon name="play" size={11} color="#fff" fill="#fff" /><Text style={s.cellT}>{formatNum(x.view_count ?? 0)}</Text></View>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {menu && (
        <Pressable style={s.sheetBg} onPress={() => setMenu(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <View style={s.grab} />
            {([
              ['wallet', 'Wallet', 'Coins & history', () => onOpen('wallet')],
              ['store', 'Marketplace', 'Sell and buy', () => onOpen('market')],
              ['users', 'Groups', 'Your communities', () => onOpen('groups')],
              ['note', 'Your note', 'Write and save personal notes', onOpenNotes],
              ['pencil', 'Edit profile', 'Photo, name, bio & links', openEdit],
              ['settings', 'Settings & account', 'Log in, log out & password', () => onOpen('auth')],
            ] as [IconName, string, string, () => void][]).map(([ic, l, h, fn]) => (
              <Pressable key={l} style={s.row} onPress={() => go(fn)}>
                <Icon name={ic} size={20} color={O} />
                <View style={{ flex: 1 }}><Text style={s.rowT}>{l}</Text><Text style={s.rowH}>{h}</Text></View>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      )}

      {editing && draft && (
        <View style={s.sheetBg}>
          <View style={[s.sheet, { maxHeight: '88%' }]}>
            <View style={s.grab} />
            <ScrollView contentContainerStyle={{ gap: 10 }}>
              <Text style={s.rowT}>Edit profile</Text>
              <View style={{ alignItems: 'center', gap: 8 }}>
                <View style={s.avatar}>{draft.avatar_url ? <Image source={{ uri: draft.avatar_url }} style={StyleSheet.absoluteFill} /> : <Text style={s.avT}>{initials(draft.display_name || draft.username || '')}</Text>}</View>
                <Pressable style={s.primary} disabled={busy} onPress={() => void pickAvatar()}><Icon name="camera" size={16} color="#000" /><Text style={s.primaryT}>Choose from gallery</Text></Pressable>
              </View>
              <TextInput style={s.input} value={draft.display_name ?? ''} onChangeText={(v) => setDraft({ ...draft, display_name: v })} placeholder="Name" placeholderTextColor="#777" />
              <TextInput style={s.input} value={draft.username ?? ''} onChangeText={(v) => setDraft({ ...draft, username: v })} placeholder="username" autoCapitalize="none" placeholderTextColor="#777" />
              <TextInput style={[s.input, { minHeight: 70 }]} multiline value={draft.bio} onChangeText={(v) => setDraft({ ...draft, bio: v })} placeholder="Bio" maxLength={300} placeholderTextColor="#777" />
              {SOCIALS.map((x) => (
                <TextInput key={x.id} style={s.input} autoCapitalize="none" value={draft.links[x.id] ?? ''} placeholder={`${x.label} link (https://…)`} placeholderTextColor="#777"
                  onChangeText={(v) => setDraft({ ...draft, links: { ...draft.links, [x.id]: v.trim() } })} />
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Pressable style={[s.outline, { flex: 1 }]} onPress={() => setEditing(false)}><Text style={s.actionT}>Cancel</Text></Pressable>
              <Pressable style={[s.primary, { flex: 1 }]} disabled={busy} onPress={() => void save()}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.primaryT}>Save changes</Text>}</Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 110 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  hBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  barT: { color: '#fff', fontWeight: '800', fontSize: 18 },
  avatar: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#0A0A0B', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avT: { color: O, fontSize: 30, fontWeight: '800' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700', marginTop: 12, textAlign: 'center' },
  handle: { color: 'rgba(255,255,255,0.45)', fontSize: 12, fontWeight: '600', marginTop: 2 },
  stats: { flexDirection: 'row', marginTop: 16, width: '100%', maxWidth: 384 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statDiv: { borderLeftWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  statN: { color: '#fff', fontSize: 18, fontWeight: '800' },
  statL: { color: 'rgba(255,255,255,0.5)', fontSize: 11, fontWeight: '500' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 20 },
  action: { flex: 1, height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,165,0,0.7)' },
  actionT: { color: '#fff', fontSize: 14, fontWeight: '700' },
  bio: { color: 'rgba(255,255,255,0.85)', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 16 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.1)', marginTop: 24 },
  tab: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10 },
  tabT: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontWeight: '700' },
  tabLine: { position: 'absolute', bottom: 0, width: 40, height: 2, borderRadius: 1, backgroundColor: O },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 64 },
  emptyI: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center' },
  emptyH: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyS: { color: 'rgba(255,255,255,0.45)', fontSize: 12, maxWidth: 240, textAlign: 'center' },
  pgrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  cell: { width: '32.4%', aspectRatio: 3 / 4, borderRadius: 8, backgroundColor: '#0D0D0F', justifyContent: 'flex-end', overflow: 'hidden' },
  cellV: { flexDirection: 'row', alignItems: 'center', gap: 3, margin: 6 },
  cellT: { color: '#fff', fontSize: 10, fontWeight: '700' },
  sheetBg: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0A0A0B', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 20, paddingBottom: 32, gap: 8 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)' },
  rowT: { color: '#fff', fontSize: 14, fontWeight: '700' },
  rowH: { color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '600' },
  input: { backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(255,165,0,0.45)' },
  primary: { flexDirection: 'row', gap: 6, backgroundColor: O, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primaryT: { color: '#000', fontWeight: '800' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', borderRadius: 12, padding: 12, alignItems: 'center' },
});
