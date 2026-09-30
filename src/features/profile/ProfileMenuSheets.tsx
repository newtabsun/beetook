import { notify } from '../../lib/notify';
// Profile menu sheets — mirror the web Profile menu (Analytics, VIP, Settings, Help, About, Share, Rank, Follow us).
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icons';
import { fetchMyPosts, formatNum, type Post, type Profile } from '../../lib/api';
import { supabase, T } from '../../lib/supabase';

const O = '#FFA500';
export const APP_VERSION = '1.0.0';
const SUPPORT = 'support@beetook.com';
const TERMS = 'https://beetook.com/terms';
const PRIVACY = 'https://beetook.com/privacy';
const FAQS = [
  ['How do I recharge my wallet?', 'Open Wallet from the profile menu and tap Recharge. Checkout opens once payments are enabled.'],
  ['When do withdrawals arrive?', 'Withdrawals are reviewed and land in your mobile money or bank account within 24 hours.'],
  ['How do I make my account private?', 'Open Settings & privacy from the profile menu to manage your account.'],
  ['How do I delete my account?', `Email ${SUPPORT} from your account email and we will remove it within 30 days.`],
];
const OFFICIAL = [
  ['Telegram', 'https://t.me/beetook'], ['TikTok', 'https://www.tiktok.com/@beetook'], ['Facebook', 'https://facebook.com/beetook'],
  ['YouTube', 'https://youtube.com/@beetook'], ['Instagram', 'https://instagram.com/beetook'], ['X', 'https://x.com/beetook'],
];

export type MenuSheet = 'analytics' | 'vip' | 'settings' | 'help' | 'about' | 'rank' | 'follow';

const open = (url: string) => void Linking.openURL(url).catch(() => notify('Could not open link'));

function Panel({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ReactNode }) {
  return (
    <Pressable style={s.bg} onPress={onClose}>
      <Pressable style={s.sheet} onPress={() => undefined}>
        <View style={s.grab} />
        <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Text style={s.h}>{title}</Text>
          {!!sub && <Text style={s.sub}>{sub}</Text>}
          {children}
        </ScrollView>
      </Pressable>
    </Pressable>
  );
}

function Row({ icon, label, hint, onPress }: { icon: IconName; label: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable style={s.row} onPress={onPress}>
      <Icon name={icon} size={18} color={O} />
      <View style={{ flex: 1 }}><Text style={s.rowT}>{label}</Text>{!!hint && <Text style={s.rowH}>{hint}</Text>}</View>
    </Pressable>
  );
}

function Analytics() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => { fetchMyPosts('published').then(setPosts).catch(() => setPosts([])); }, []);
  if (!posts) return <ActivityIndicator color={O} />;
  const views = posts.reduce((n, x) => n + (x.view_count ?? 0), 0);
  const top = [...posts].sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0)).slice(0, 5);
  return (
    <>
      <View style={s.cards}>
        {[['eye', formatNum(views), 'Video views'], ['video', String(posts.length), 'Published posts']].map(([ic, v, l]) => (
          <View key={l} style={s.card}><Icon name={ic as IconName} size={16} color={O} /><Text style={s.cardV}>{v}</Text><Text style={s.rowH}>{l}</Text></View>
        ))}
      </View>
      <Text style={s.rowT}>Top performing reels</Text>
      {top.length === 0 ? <Text style={s.sub}>Post your first reel to see analytics.</Text> : top.map((x, i) => (
        <View key={x.id} style={s.top}>
          <Text style={s.rank}>{i + 1}</Text>
          {x.media_urls[0] ? <Image source={{ uri: x.media_urls[0] }} style={s.thumb} /> : <View style={s.thumb} />}
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.rowT}>{x.caption || 'Untitled'}</Text><Text style={s.rowH}>{formatNum(x.view_count ?? 0)} views</Text></View>
        </View>
      ))}
    </>
  );
}

function Rank({ meId }: { meId?: string }) {
  const [rows, setRows] = useState<Profile[] | null>(null);
  useEffect(() => {
    void supabase.from(T.profiles).select('id,username,display_name,avatar_url,followers_count').order('followers_count', { ascending: false }).limit(20)
      .then(({ data }) => setRows((data ?? []) as Profile[]));
  }, []);
  if (!rows) return <ActivityIndicator color={O} />;
  if (!rows.length) return <Text style={s.sub}>No ranked users yet.</Text>;
  return <>{rows.map((r, i) => (
    <View key={r.id} style={[s.top, r.id === meId && { borderColor: O }]}>
      <Text style={s.rank}>{i + 1}</Text>
      <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.rowT}>{r.display_name || r.username}</Text><Text style={s.rowH}>@{r.username}</Text></View>
      <Text style={s.rowT}>{formatNum(r.followers_count ?? 0)}</Text>
    </View>
  ))}</>;
}

export function ProfileMenuSheet({ kind, me, onClose }: { kind: MenuSheet; me: Profile | null; onClose: () => void }) {
  const [faq, setFaq] = useState(0);
  const logout = () => void supabase.auth.signOut();
  switch (kind) {
    case 'analytics': return <Panel title="Dashboard" sub="Views and top videos from your published posts." onClose={onClose}><Analytics /></Panel>;
    case 'rank': return <Panel title="Rank" sub="Top users by followers." onClose={onClose}><Rank meId={me?.id} /></Panel>;
    case 'vip': return (
      <Panel title="VIP" sub="VIP gives a gold ring, a badge next to your name and free profile edits." onClose={onClose}>
        <Row icon="crown" label="Not active" hint="VIP purchase opens once payments are enabled" onPress={() => notify('VIP', 'VIP purchase opens once payments are enabled.')} />
      </Panel>);
    case 'settings': return (
      <Panel title="Settings & privacy" onClose={onClose}>
        <Row icon="lock" label="Change password" hint="We email you a reset link" onPress={async () => {
          const { data } = await supabase.auth.getUser();
          const email = data.user?.email;
          if (!email) return notify('No email on this account');
          const { error } = await supabase.auth.resetPasswordForEmail(email);
          notify(error ? 'Error' : 'Check your email', error ? error.message : `Reset link sent to ${email}`);
        }} />
        <Row icon="shield" label="Privacy policy" onPress={() => open(PRIVACY)} />
        <Row icon="logout" label="Log out" onPress={logout} />
      </Panel>);
    case 'help': return (
      <Panel title="Help & support" sub="Answers to the questions creators ask us most." onClose={onClose}>
        {FAQS.map(([q, a], i) => (
          <Pressable key={q} style={s.faq} onPress={() => setFaq(faq === i ? -1 : i)}>
            <Text style={s.rowT}>{q}</Text>{faq === i && <Text style={s.faqA}>{a}</Text>}
          </Pressable>
        ))}
        <Pressable style={s.primary} onPress={() => open(`mailto:${SUPPORT}`)}><Icon name="send" size={16} color="#000" /><Text style={s.primaryT}>Email support</Text></Pressable>
        <Text style={[s.sub, { textAlign: 'center' }]}>{SUPPORT}</Text>
      </Panel>);
    case 'about': return (
      <Panel title="About Bee Took" sub="Short videos, live rooms and creator tools — made in Addis Ababa." onClose={onClose}>
        <Image source={require('../../../assets/logo.png')} style={{ width: 56, height: 56, alignSelf: 'center' }} resizeMode="contain" />
        <Text style={[s.sub, { textAlign: 'center' }]}>Version {APP_VERSION}</Text>
        <Row icon="shield" label="Terms of service" onPress={() => open(TERMS)} />
        <Row icon="lock" label="Privacy policy" onPress={() => open(PRIVACY)} />
      </Panel>);
    case 'follow': return (
      <Panel title="Follow us" sub="Our social media" onClose={onClose}>
        {OFFICIAL.map(([l, u]) => <Row key={l} icon="globe" label={l} hint={u} onPress={() => open(u)} />)}
      </Panel>);
  }
}

export const shareProfile = (username?: string | null) =>
  void Share.share({ message: `@${username ?? ''} on Bee Took — https://beetook.com/u/${username ?? ''}` });

const s = StyleSheet.create({
  bg: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end', zIndex: 20 },
  sheet: { maxHeight: '85%', backgroundColor: '#0A0A0B', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 20, paddingBottom: 32 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 12 },
  h: { color: '#fff', fontSize: 15, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)' },
  rowT: { color: '#fff', fontSize: 13, fontWeight: '700' },
  rowH: { color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '600' },
  cards: { flexDirection: 'row', gap: 10 },
  card: { flex: 1, gap: 4, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F' },
  cardV: { color: '#fff', fontSize: 20, fontWeight: '800' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  rank: { color: O, fontWeight: '800', width: 18, textAlign: 'center' },
  thumb: { width: 36, height: 48, borderRadius: 6, backgroundColor: '#111' },
  faq: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: '#0D0D0F', gap: 8 },
  faqA: { color: 'rgba(255,255,255,0.6)', fontSize: 12, lineHeight: 18 },
  primary: { flexDirection: 'row', gap: 6, backgroundColor: O, borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryT: { color: '#000', fontWeight: '800' },
});
