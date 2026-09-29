import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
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
import { UserProfileScreen } from './src/features/profile/UserProfileScreen';
import { AuthScreen, useSession } from './src/features/auth/AuthScreen';
import { SoundScreen } from './src/features/social/Sheets';

type Tab = 'home' | 'live' | 'post' | 'inbox' | 'profile';
const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' }, { id: 'live', label: 'Live' }, { id: 'post', label: '＋' }, { id: 'inbox', label: 'Inbox' }, { id: 'profile', label: 'Profile' },
];

function Toast({ label, onDone }: { label: string; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 2500); return () => clearTimeout(t); }, [onDone]);
  return <View style={s.progress}><Text style={s.progressT}>{label}</Text></View>;
}

function Main({ userId }: { userId: string }) {
  const [tab, setTab] = useState<Tab>('home');
  const [notesOpen, setNotesOpen] = useState(false);
  const [sub, setSub] = useState<null | 'wallet' | 'groups' | 'market' | 'auth'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [feedKey, setFeedKey] = useState(0);
  const [viewUser, setViewUser] = useState<string | null>(null);
  const [sound, setSound] = useState<string | null>(null);
  const posts = usePosts();
  const session = useSession();

  let body;
  const back = () => setSub(null);
  if (sound) body = <SoundScreen sound={sound} onBack={() => setSound(null)} onUser={(id) => { setSound(null); setViewUser(id); }} />;
  else if (viewUser) body = <UserProfileScreen userId={viewUser} onBack={() => setViewUser(null)} />;
  else if (sub === 'wallet') body = <WalletScreen onBack={back} />;
  else if (sub === 'groups') body = <GroupsScreen onBack={back} />;
  else if (sub === 'market') body = <MarketScreen onBack={back} />;
  else if (sub === 'auth') body = <AuthScreen onBack={back} session={session} />;
  else if (notesOpen) body = <NotesScreen onBack={() => setNotesOpen(false)} />;
  else if (tab === 'home') body = <FeedScreen key={feedKey} onUser={setViewUser} onSound={setSound} />;
  else if (tab === 'live') body = <LiveScreen />;
  else if (tab === 'post') body = (
    <PostFlowScreen drafts={posts.drafts} onPost={posts.publish} onDraft={posts.saveDraft} onDeleteDraft={posts.deleteDraft}
      onClose={(msg) => { setTab('home'); if (msg) { setToast(msg); setFeedKey((k) => k + 1); } }} />
  );
  else if (tab === 'inbox') body = <InboxScreen />;
  else body = <ProfileScreen key={userId} onOpenNotes={() => setNotesOpen(true)} onOpen={setSub} />;

  return (
    <>
      <View style={s.body}>
        {body}
        {toast && <Toast label={toast} onDone={() => setToast(null)} />}
      </View>
      {!notesOpen && !sub && !viewUser && !sound && (
        <View style={s.tabs}>
          {TABS.map((t) => (
            <Pressable key={t.id} onPress={() => setTab(t.id)} style={s.tab}>
              <Text style={[s.tabText, t.id === 'post' && s.plus, tab === t.id && { color: colors.primary }]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

export default function App() {
  const [splash, setSplash] = useState(true);
  const session = useSession();
  useEffect(() => { const t = setTimeout(() => setSplash(false), 1000); return () => clearTimeout(t); }, []);

  if (splash || session.loading) {
    return (
      <View style={[s.root, s.center]}>
        <StatusBar style="light" />
        <Image source={require('./assets/logo.png')} style={{ width: 120, height: 120 }} resizeMode="contain" />
        <Text style={s.brand}>Bee Took</Text>
        {!splash && <ActivityIndicator color={colors.primary} />}
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar style="light" />
        {session.session ? <Main key={session.session.user.id} userId={session.session.user.id} /> : <AuthScreen session={session} />}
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
  progress: { position: 'absolute', top: 50, right: 12, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  progressT: { color: '#fff', fontWeight: '800', fontSize: 12 },
});
