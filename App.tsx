import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { videos, type Video } from './src/data/mock';
import { FeedScreen } from './src/features/feed/FeedScreen';
import { LiveScreen } from './src/features/live/LiveScreen';
import { NotesScreen } from './src/features/notes/NotesScreen';
import { PostFlowScreen } from './src/features/post/PostFlowScreen';
import { usePosts } from './src/features/post/usePosts';
import { ProfileScreen } from './src/features/profile/ProfileScreen';
import { colors } from './src/theme';
import { InboxScreen } from './src/features/inbox/InboxScreen';
import { WalletScreen } from './src/features/wallet/WalletScreen';
import { GroupsScreen } from './src/features/social/GroupsScreen';
import { MarketScreen } from './src/features/social/MarketScreen';
import { AuthScreen, useSession } from './src/features/auth/AuthScreen';
import { PostMedia } from './src/features/editor/PostMedia';

type Tab = 'home' | 'live' | 'post' | 'inbox' | 'profile';
const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' }, { id: 'live', label: 'Live' }, { id: 'post', label: '＋' }, { id: 'inbox', label: 'Inbox' }, { id: 'profile', label: 'Profile' },
];

/** Simulated upload progress chip (port of web PostingProgress). */
function PostingProgress({ label, onDone }: { label: string; onDone: () => void }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    if (pct >= 100) { const t = setTimeout(onDone, 2200); return () => clearTimeout(t); }
    const t = setTimeout(() => setPct((p) => Math.min(100, p + 4 + Math.random() * 8)), 180);
    return () => clearTimeout(t);
  }, [pct, onDone]);
  return <View style={s.progress}><Text style={s.progressT}>{pct >= 100 ? '✓ Posted 🎉' : `${Math.round(pct)}% · ${label}`}</Text></View>;
}

export default function App() {
  const [splash, setSplash] = useState(true);
  const [tab, setTab] = useState<Tab>('home');
  const [notesOpen, setNotesOpen] = useState(false);
  const [sub, setSub] = useState<null | 'wallet' | 'groups' | 'market' | 'auth'>(null);
  const session = useSession();
  const [posting, setPosting] = useState<string | null>(null);
  const posts = usePosts();

  useEffect(() => { const t = setTimeout(() => setSplash(false), 1400); return () => clearTimeout(t); }, []);

  const feed = useMemo<Video[]>(() => [
    ...posts.published.map((p) => ({
      id: p.id, poster: { uri: p.sources[0] }, images: p.kind === 'photos' ? p.sources : undefined,
      user: 'Bee Took Creator', handle: '@beetook_official', verified: true, caption: p.caption, tags: [],
      music: 'Original audio', likes: 0, comments: [], shares: 0, saves: 0, views: '0', avatarColor: colors.primary,
    })),
    ...videos,
  ], [posts.published]);

  if (splash) {
    return (
      <View style={[s.root, s.center]}>
        <StatusBar style="light" />
        <Image source={require('./assets/logo.png')} style={{ width: 120, height: 120 }} resizeMode="contain" />
        <Text style={s.brand}>Bee Took</Text>
      </View>
    );
  }

  let body;
  const back = () => setSub(null);
  if (sub === 'wallet') body = <WalletScreen onBack={back} />;
  else if (sub === 'groups') body = <GroupsScreen onBack={back} />;
  else if (sub === 'market') body = <MarketScreen onBack={back} />;
  else if (sub === 'auth') body = <AuthScreen onBack={back} session={session} />;
  else if (notesOpen) body = <NotesScreen onBack={() => setNotesOpen(false)} />;
  else if (tab === 'home') body = <FeedScreen items={feed} />;
  else if (tab === 'live') body = <LiveScreen />;
  else if (tab === 'post') body = (
    <PostFlowScreen drafts={posts.drafts} onPost={posts.publish} onDraft={posts.saveDraft} onDeleteDraft={posts.deleteDraft}
      onClose={(msg) => { setTab('home'); if (msg) setPosting(msg); }} />
  );
  else if (tab === 'inbox') body = <InboxScreen />;
  else body = <ProfileScreen onOpenNotes={() => setNotesOpen(true)} onOpen={setSub} />;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar style="light" />
        <View style={s.body}>
          {body}
          {posting && <PostingProgress key={posting} label={posting} onDone={() => setPosting(null)} />}
        </View>
        {!notesOpen && !sub && (
          <View style={s.tabs}>
            {TABS.map((t) => (
              <Pressable key={t.id} onPress={() => setTab(t.id)} style={s.tab}>
                <Text style={[s.tabText, t.id === 'post' && s.plus, tab === t.id && { color: colors.primary }]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  brand: { color: colors.primary, fontSize: 28, fontWeight: '900' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabText: { color: colors.mutedForeground, fontWeight: '700' },
  plus: { fontSize: 20, color: '#fff' },
  progress: { position: 'absolute', top: 50, right: 12, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  progressT: { color: '#fff', fontWeight: '800', fontSize: 12 },
});
