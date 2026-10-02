import { DialogHost } from './src/components/DialogHost';
import { Splash } from './src/components/Splash';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { setInboxNavigator } from './src/lib/inboxNav';
import { setLiveNavigator, startPresence } from './src/lib/presence';
import { LiveRoomView } from './src/features/live/LiveRoom';
import type { LiveRoom } from './src/lib/api';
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
import { ProfileMenuPage, type MenuSheet } from './src/features/profile/ProfileMenuSheets';
import { GroupsScreen } from './src/features/social/GroupsScreen';
import { MarketScreen } from './src/features/social/MarketScreen';
import { UserProfileScreen } from './src/features/profile/UserProfileScreen';
import { AuthScreen, useSession } from './src/features/auth/AuthScreen';
import { SoundScreen } from './src/features/social/Sheets';
import { BottomNav, type Tab } from './src/components/BottomNav';
import { Icon, type IconName } from './src/components/Icons';
import type { PostMode } from './src/features/post/PostFlowScreen';

const CREATE_OPTIONS: { mode: PostMode | 'live'; icon: IconName; title: string; desc: string }[] = [
  { mode: 'upload', icon: 'video', title: 'Upload video', desc: 'Pick a reel from your gallery' },
  { mode: 'live', icon: 'radio', title: 'Go Live', desc: 'Stream to your followers in real time' },
  { mode: 'record', icon: 'camera', title: 'Record', desc: 'Shoot straight from your camera' },
  { mode: 'photo', icon: 'image', title: 'Photo post', desc: 'Carousel of up to 35 photos' },
];

function Toast({ label, onDone }: { label: string; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 2500); return () => clearTimeout(t); }, [onDone]);
  return <View style={s.progress}><Text style={s.progressT}>{label}</Text></View>;
}

function Main({ userId }: { userId: string }) {
  const [tab, setTab] = useState<Tab>('home');
  const [notesOpen, setNotesOpen] = useState(false);
  const [sub, setSub] = useState<null | 'wallet' | 'groups' | 'market' | 'auth' | MenuSheet>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [feedKey, setFeedKey] = useState(0);
  const [viewUser, setViewUser] = useState<string | null>(null);
  const [chatPeer, setChatPeer] = useState<{ id: string; username: string | null; display_name: string | null } | null>(null);
  const [sound, setSound] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [postMode, setPostMode] = useState<PostMode>('upload');
  const [liveCreate, setLiveCreate] = useState(0);
  const [liveFull, setLiveFull] = useState(false);
  const [chatDraft, setChatDraft] = useState<string | undefined>(undefined);
  const [chatReturn, setChatReturn] = useState<{ tab: Tab; sub: typeof sub } | null>(null);
  const posts = usePosts();
  const session = useSession();
  const [liveRoom, setLiveRoom] = useState<LiveRoom | null>(null);
  useEffect(() => startPresence(userId), [userId]);
  useEffect(() => setLiveNavigator(setLiveRoom), []);
  useEffect(() => setInboxNavigator((peer, draft) => {
    setChatReturn({ tab, sub }); setViewUser(null); setSound(null); setSub(null); setNotesOpen(false);
    setChatDraft(draft); setChatPeer(peer); setTab('inbox');
  }), [tab, sub]);
  const closeChat = () => {
    setChatPeer(null); setChatDraft(undefined);
    if (chatReturn) { setTab(chatReturn.tab); setSub(chatReturn.sub); setChatReturn(null); }
  };

  let body;
  const back = () => setSub(null);
  if (liveRoom) body = <LiveRoomView room={liveRoom} onClose={() => setLiveRoom(null)} />;
  else if (sound) body = <SoundScreen sound={sound} onBack={() => setSound(null)} onUser={(id) => { setSound(null); setViewUser(id); }} />;
  else if (viewUser) body = <UserProfileScreen userId={viewUser} onBack={() => setViewUser(null)} onUser={setViewUser} onMessage={(peer) => { setViewUser(null); setSound(null); setSub(null); setChatPeer(peer); setTab('inbox'); }} />;
  else if (sub === 'wallet') body = <WalletScreen onBack={back} />;
  else if (sub === 'groups') body = <GroupsScreen onBack={back} />;
  else if (sub === 'market') body = <MarketScreen onBack={back} />;
  else if (sub === 'auth') body = <AuthScreen onBack={back} session={session} />;
  else if (sub) body = <ProfileMenuPage kind={sub} onBack={back} onNavigate={setSub} />;
  else if (notesOpen) body = <NotesScreen onBack={() => setNotesOpen(false)} />;
  else if (tab === 'home') body = <FeedScreen key={feedKey} onUser={setViewUser} onSound={setSound} onDuet={() => { setPostMode('record'); setTab('post'); }} />;
  else if (tab === 'live') body = <LiveScreen key={liveCreate} autoCreate={liveCreate > 0} onFull={setLiveFull} />;
  else if (tab === 'post') body = (
    <PostFlowScreen key={postMode} mode={postMode} drafts={posts.drafts} onPost={posts.publish} onDraft={posts.saveDraft} onDeleteDraft={posts.deleteDraft}
      onClose={(msg) => { setTab('home'); if (msg) { setToast(msg); setFeedKey((k) => k + 1); } }} />
  );
  else if (tab === 'inbox') body = <InboxScreen key={chatPeer?.id ?? 'inbox'} onUser={setViewUser} initialPeer={chatPeer} initialDraft={chatDraft} onPeerClosed={closeChat} />;
  else body = <ProfileScreen key={userId} onOpenNotes={() => setNotesOpen(true)} onOpen={setSub} />;

  return (
    <>
      <View style={s.body}>
        {body}
        {toast && <Toast label={toast} onDone={() => setToast(null)} />}
      </View>
      {!liveRoom && !notesOpen && !sub && !viewUser && !sound && !(tab === 'live' && liveFull) && (
        <BottomNav tab={tab} onTab={(t) => { if (t === 'post') return setCreateOpen(true); if (t === 'live') setLiveCreate(0); setChatReturn(null); setTab(t); }} />
      )}
      {createOpen && (
        <Pressable style={s.sheetBg} onPress={() => setCreateOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <Text style={s.sheetH}>Create</Text>
            <Text style={s.sheetS}>Pick how you want to post</Text>
            <View style={s.grab} />
            {CREATE_OPTIONS.map((o) => (
              <Pressable key={o.mode} style={s.sheetRow} onPress={() => {
                setCreateOpen(false);
                if (o.mode === 'live') { setLiveCreate((k) => k + 1); setTab('live'); } else { setPostMode(o.mode); setTab('post'); }
              }}>
                <View style={s.sheetIc}><Icon name={o.icon} size={20} color="#000" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.sheetT}>{o.title}</Text>
                  <Text style={s.sheetD}>{o.desc}</Text>
                </View>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      )}
    </>
  );
}

export default function App() {
  const [splash, setSplash] = useState(true);
  const session = useSession();
  const done = useCallback(() => setSplash(false), []);

  if (splash) return <View style={s.full}><StatusBar style="light" /><Splash onDone={done} /></View>;
  if (session.loading) {
    return (
      <View style={[s.root, s.center]}>
        <StatusBar style="light" />
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar style="light" />
        {session.session ? <Main key={session.session.user.id} userId={session.session.user.id} /> : <AuthScreen session={session} />}
        <DialogHost />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  full: { flex: 1, width: '100%', backgroundColor: '#000' },
  root: { flex: 1, backgroundColor: colors.background, width: '100%', maxWidth: 430, alignSelf: 'center' },
  body: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  brand: { color: colors.primary, fontSize: 28, fontWeight: '900' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border },
  sheetBg: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0A0A0B', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 24, paddingBottom: 40, gap: 12 },
  grab: { position: 'absolute', top: 12, alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  sheetH: { color: '#fff', fontSize: 20, fontWeight: '900', marginTop: 8 },
  sheetS: { color: 'rgba(255,255,255,0.5)', fontSize: 14, marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 16, padding: 16 },
  sheetIc: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#FFA500', alignItems: 'center', justifyContent: 'center' },
  sheetT: { color: '#fff', fontWeight: '700', fontSize: 14 },
  sheetD: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabText: { color: colors.mutedForeground, fontWeight: '700' },
  plus: { fontSize: 20, color: '#fff' },
  progress: { position: 'absolute', top: 50, right: 12, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  progressT: { color: '#fff', fontWeight: '800', fontSize: 12 },
});
