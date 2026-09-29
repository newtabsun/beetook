// Inbox: Messages + Activity tabs backed by Supabase (messages, notifications).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  fetchConversations, fetchNotifications, fetchThread, findUser, markNotificationsRead, myId, sendMessage, whoName,
  type Conversation, type Message, type Notification,
} from '../../lib/api';
import { colors } from '../../theme';
import { Icon } from '../../components/Icons';
import { GroupsScreen } from '../social/GroupsScreen';
import { MarketScreen } from '../social/MarketScreen';

type Peer = Conversation['peer'];
type Tab = 'messages' | 'groups' | 'activity' | 'market';
const TABS: [Tab, string][] = [['messages', 'Messages'], ['groups', 'Groups'], ['activity', 'Alerts'], ['market', 'Market']];
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

function Avatar({ name }: { name: string }) {
  return <View style={s.av}><Text style={s.avT}>{name[0]?.toUpperCase()}</Text></View>;
}
function State({ loading, error, empty }: { loading: boolean; error: string; empty: string | false }) {
  if (loading) return <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />;
  if (error) return <Text style={[s.center, { color: '#FF6B6B' }]}>{error}</Text>;
  return empty ? <Text style={s.center}>{empty}</Text> : null;
}

function Thread({ peer, onBack, onUser }: { peer: Peer; onBack: () => void; onUser?: (id: string) => void }) {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [me, setMe] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const [m, id] = await Promise.all([fetchThread(peer.id), myId()]); setMsgs(m); setMe(id); setError(''); }
    catch (e) { setError((e as Error).message); setMsgs((x) => x ?? []); }
  }, [peer.id]);
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  const send = async () => {
    const body = text.trim(); if (!body) return;
    setText('');
    try { await sendMessage(peer.id, body); await load(); } catch (e) { setError((e as Error).message); setText(body); }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={s.head}>
        <Pressable accessibilityLabel="Back" onPress={onBack} hitSlop={10}><Icon name="back" size={22} /></Pressable>
        <Pressable onPress={() => onUser?.(peer.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar name={whoName(peer)} />
          <View><Text style={s.name}>{whoName(peer)}</Text>{!!peer.username && <Text style={s.muted}>@{peer.username}</Text>}</View>
        </Pressable>
      </View>
      <State loading={msgs === null} error={error} empty={msgs?.length === 0 && 'Send a message to start the conversation.'} />
      <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} data={msgs ?? []} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 12, gap: 8 }}
        renderItem={({ item }) => (
          <View style={[s.bubble, item.sender_id === me ? s.me : s.them]}>
            <Text style={{ color: item.sender_id === me ? '#000' : '#fff' }}>{item.body}</Text>
          </View>
        )} />
      <View style={s.composer}>
        <TextInput value={text} onChangeText={setText} placeholder="Message…" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} onSubmitEditing={send} />
        <Pressable onPress={send} style={s.send}><Icon name="send" size={18} color="#000" /></Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

export function InboxScreen({ onUser }: { onUser?: (id: string) => void } = {}) {
  const [tab, setTab] = useState<Tab>('messages');
  const [convos, setConvos] = useState<Conversation[] | null>(null);
  const [notes, setNotes] = useState<Notification[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Peer | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      if (tab === 'messages') setConvos(await fetchConversations());
      else { setNotes(await fetchNotifications()); await markNotificationsRead(); }
      setError('');
    } catch (e) { setError((e as Error).message); if (tab === 'messages') setConvos((c) => c ?? []); else setNotes((n) => n ?? []); }
  }, [tab]);
  useEffect(() => { if (!open) void load(); }, [load, open]);

  const startChat = async () => {
    try {
      const u = await findUser(search);
      if (!u) { setError('User not found'); return; }
      setSearch(''); setOpen(u);
    } catch (e) { setError((e as Error).message); }
  };

  if (open) return <Thread peer={open} onBack={() => setOpen(null)} onUser={onUser} />;
  const markAll = async () => {
    try { await markNotificationsRead(); setNotes((n) => n?.map((x) => ({ ...x, read: true })) ?? n); } catch (e) { setError((e as Error).message); }
  };
  return (
    <View style={{ flex: 1, paddingTop: 12 }}>
      <View style={s.top}>
        <Text style={s.h2}>In<Text style={{ color: colors.primary }}>box</Text></Text>
        <Pressable testID="mark-all-read" onPress={() => void markAll()}><Text style={s.mark}>Mark all read</Text></Pressable>
      </View>
      <View style={s.pills}>
        {TABS.map(([t, label]) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[s.pill, tab === t && { backgroundColor: colors.primary }]}>
            <Text style={[s.pillT, tab === t && { color: '#000', fontWeight: '900' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'groups' ? <GroupsScreen onBack={() => setTab('messages')} /> : tab === 'market' ? <MarketScreen embedded onBack={() => setTab('messages')} /> : tab === 'messages' ? (
        <>
          <View style={s.composer}>
            <TextInput value={search} onChangeText={setSearch} placeholder="@username to message" autoCapitalize="none" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} onSubmitEditing={startChat} />
            <Pressable onPress={startChat} style={s.send}><Icon name="plus" size={18} color="#000" /></Pressable>
          </View>
          <State loading={convos === null} error={error} empty={convos?.length === 0 && 'No messages yet.'} />
          <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} data={convos ?? []} keyExtractor={(c) => c.peer.id} renderItem={({ item }) => (
            <Pressable style={s.row} onPress={() => setOpen(item.peer)}>
              <Avatar name={whoName(item.peer)} />
              <View style={{ flex: 1 }}><Text style={s.name}>{whoName(item.peer)}</Text><Text style={s.muted} numberOfLines={1}>{item.last.recipient_id === item.peer.id ? 'You: ' : ''}{item.last.body}</Text></View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={s.muted}>{ago(item.last.created_at)}</Text>
                {item.unread > 0 && <Text style={s.badge}>{item.unread}</Text>}
              </View>
            </Pressable>
          )} />
        </>
      ) : (
        <>
          <State loading={notes === null} error={error} empty={notes?.length === 0 && 'No activity yet.'} />
          <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} data={notes ?? []} keyExtractor={(n) => n.id} renderItem={({ item }) => (
            <View style={[s.row, !item.read && { backgroundColor: 'rgba(255,165,0,0.07)' }]}>
              <Avatar name={whoName(item.actor)} />
              <Text style={{ flex: 1, color: '#fff' }}><Text style={{ fontWeight: '800' }}>{whoName(item.actor)} </Text>{item.text}</Text>
              <Text style={s.muted}>{ago(item.created_at)}</Text>
            </View>
          )} />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 16 },
  h2: { color: '#fff', fontSize: 24, fontWeight: '900' },
  mark: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  pills: { flexDirection: 'row', gap: 4, padding: 4, marginHorizontal: 16, marginBottom: 16, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  pill: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 99 },
  pillT: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700' },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabOn: { borderBottomWidth: 2, borderColor: colors.primary },
  tabT: { color: 'rgba(255,255,255,0.5)', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  av: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  avT: { fontWeight: '900', color: '#000' },
  name: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  center: { color: 'rgba(255,255,255,0.55)', textAlign: 'center', marginTop: 24, paddingHorizontal: 20 },
  badge: { backgroundColor: colors.primary, color: '#000', fontWeight: '900', fontSize: 11, paddingHorizontal: 6, borderRadius: 99 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  h: { color: '#fff', fontSize: 20, fontWeight: '900' },
  bubble: { maxWidth: '78%', padding: 10, borderRadius: 16 },
  me: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  them: { alignSelf: 'flex-start', backgroundColor: '#222' },
  composer: { flexDirection: 'row', gap: 8, padding: 10 },
  input: { flex: 1, backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 99, paddingHorizontal: 14, minHeight: 42 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
