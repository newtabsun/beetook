import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SocialIcon } from '../../components/SocialIcon';
import { fetchMyProfile, updateProfile, uploadMedia, type Profile } from '../../lib/api';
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

  useEffect(() => { fetchMyProfile().then(setP).catch((e: Error) => setErr(e.message)); }, []);

  const pickAvatar = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (r.canceled) return;
    setBusy(true);
    try { const url = await uploadMedia(r.assets[0].uri, 'photo'); await updateProfile({ avatar_url: url }); setP((x) => x && { ...x, avatar_url: url }); }
    catch (e) { Alert.alert('ስህተት', (e as Error).message); }
    setBusy(false);
  };
  const save = async () => {
    if (!draft) return;
    const username = (draft.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) return Alert.alert('Username 3-30 ፊደል (a-z, 0-9, _ .) መሆን አለበት');
    setBusy(true);
    try {
      const patch = { username, display_name: draft.display_name?.trim() || null, bio: draft.bio.slice(0, 300), links: draft.links };
      await updateProfile(patch); setP({ ...draft, ...patch }); setEditing(false);
    } catch (e) { Alert.alert('ስህተት', (e as Error).message.includes('duplicate') ? 'ይህ username ተይዟል' : (e as Error).message); }
    setBusy(false);
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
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
              <Pressable key={x.id} style={s.social} onPress={() => void Linking.openURL(p.links[x.id]).catch(() => Alert.alert('Link መክፈት አልተቻለም'))}>
                <SocialIcon id={x.id} label={x.label} /><Text style={s.socialText}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={s.btn} onPress={() => { setDraft({ ...p, links: { ...(p.links ?? {}) } }); setEditing(true); }}><Text style={s.btnT}>Profile አስተካክል</Text></Pressable>
        </View>
      )}
      {editing && draft && (
        <View style={s.card}>
          <TextInput style={s.input} value={draft.username ?? ''} onChangeText={(v) => setDraft({ ...draft, username: v })} placeholder="username" autoCapitalize="none" placeholderTextColor="#777" />
          <TextInput style={s.input} value={draft.display_name ?? ''} onChangeText={(v) => setDraft({ ...draft, display_name: v })} placeholder="ስም" placeholderTextColor="#777" />
          <TextInput style={[s.input, { minHeight: 70 }]} multiline value={draft.bio} onChangeText={(v) => setDraft({ ...draft, bio: v })} placeholder="Bio" maxLength={300} placeholderTextColor="#777" />
          {SOCIALS.map((x) => (
            <TextInput key={x.id} style={s.input} autoCapitalize="none" value={draft.links[x.id] ?? ''} placeholder={`${x.label} link (https://…)`} placeholderTextColor="#777"
              onChangeText={(v) => setDraft({ ...draft, links: { ...draft.links, [x.id]: v.trim() } })} />
          ))}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable style={[s.outline, { flex: 1 }]} onPress={() => setEditing(false)}><Text style={s.itemText}>ሰርዝ</Text></Pressable>
            <Pressable style={[s.btn, { flex: 1 }]} disabled={busy} onPress={() => void save()}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>አስቀምጥ</Text>}</Pressable>
          </View>
        </View>
      )}
      <Pressable onPress={onOpenNotes} style={s.item}><Text style={s.itemText}>📝  Your note</Text><Text style={s.chev}>›</Text></Pressable>
      {([['wallet', '🪙  Wallet'], ['groups', '👥  Groups'], ['market', '🛍️  Market'], ['auth', '🔐  Account']] as const).map(([id, l]) => (
        <Pressable key={id} onPress={() => onOpen(id)} style={s.item}><Text style={s.itemText}>{l}</Text><Text style={s.chev}>›</Text></Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: 16, gap: 8, alignItems: 'stretch', borderWidth: 1, borderColor: colors.border },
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  social: { width: '30%', alignItems: 'center', gap: 6, paddingVertical: 8 },
  socialText: { color: colors.foreground, fontSize: 11 },
});
