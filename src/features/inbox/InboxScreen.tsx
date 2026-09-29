// Inbox (port of pages/Inbox.tsx): Messages + Activity tabs, chat thread with local sending.
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { chats as seed, notifications, type Chat } from '../../data/account';
import { colors } from '../../theme';

function Avatar({ name, color }: { name: string; color: string }) {
  return <View style={[s.av, { backgroundColor: color }]}><Text style={s.avT}>{name[0]}</Text></View>;
}

function Thread({ chat, onSend, onBack }: { chat: Chat; onSend: (text: string) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const send = () => { if (text.trim()) { onSend(text.trim()); setText(''); } };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={s.head}>
        <Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable>
        <Avatar name={chat.name} color={chat.avatarColor} />
        <View><Text style={s.name}>{chat.name}</Text><Text style={s.muted}>{chat.handle}</Text></View>
      </View>
      <FlatList data={chat.messages} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 12, gap: 8 }}
        renderItem={({ item }) => (
          <View style={[s.bubble, item.from === 'me' ? s.me : s.them]}>
            <Text style={{ color: item.from === 'me' ? '#000' : '#fff' }}>{item.text}</Text>
          </View>
        )} />
      <View style={s.composer}>
        <TextInput value={text} onChangeText={setText} placeholder="Message…" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} onSubmitEditing={send} />
        <Pressable onPress={send} style={s.send}><Text style={{ fontWeight: '900' }}>➤</Text></Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

export function InboxScreen() {
  const [tab, setTab] = useState<'messages' | 'activity'>('messages');
  const [list, setList] = useState<Chat[]>(seed);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = list.find((c) => c.id === openId);

  if (open) {
    return (
      <Thread chat={open} onBack={() => setOpenId(null)} onSend={(text) => setList((l) => l.map((c) => c.id !== open.id ? c : {
        ...c, last: `You: ${text}`, time: 'now',
        messages: [...c.messages, { id: `m${Date.now()}`, from: 'me', text, time: new Date().toTimeString().slice(0, 5) }],
      }))} />
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={s.tabs}>
        {(['messages', 'activity'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[s.tab, tab === t && s.tabOn]}>
            <Text style={[s.tabT, tab === t && { color: '#fff' }]}>{t === 'messages' ? 'Messages' : 'Activity'}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'messages' ? (
        <FlatList data={list} keyExtractor={(c) => c.id} renderItem={({ item }) => (
          <Pressable style={s.row} onPress={() => { setOpenId(item.id); setList((l) => l.map((c) => c.id === item.id ? { ...c, unread: 0 } : c)); }}>
            <Avatar name={item.name} color={item.avatarColor} />
            <View style={{ flex: 1 }}><Text style={s.name}>{item.name}</Text><Text style={s.muted} numberOfLines={1}>{item.last}</Text></View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Text style={s.muted}>{item.time}</Text>
              {item.unread > 0 && <Text style={s.badge}>{item.unread}</Text>}
            </View>
          </Pressable>
        )} />
      ) : (
        <FlatList data={notifications} keyExtractor={(n) => n.id} renderItem={({ item }) => (
          <View style={[s.row, !item.read && { backgroundColor: 'rgba(255,165,0,0.07)' }]}>
            <Avatar name={item.user} color={colors.primary} />
            <Text style={{ flex: 1, color: '#fff' }}><Text style={{ fontWeight: '800' }}>{item.user} </Text>{item.text}</Text>
            <Text style={s.muted}>{item.time}</Text>
          </View>
        )} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabOn: { borderBottomWidth: 2, borderColor: colors.primary },
  tabT: { color: 'rgba(255,255,255,0.5)', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  av: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avT: { fontWeight: '900', color: '#000' },
  name: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  badge: { backgroundColor: colors.primary, color: '#000', fontWeight: '900', fontSize: 11, paddingHorizontal: 6, borderRadius: 99 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  h: { color: '#fff', fontSize: 20, fontWeight: '900' },
  bubble: { maxWidth: '78%', padding: 10, borderRadius: 16 },
  me: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  them: { alignSelf: 'flex-start', backgroundColor: '#222' },
  composer: { flexDirection: 'row', gap: 8, padding: 10 },
  input: { flex: 1, backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 99, paddingHorizontal: 14 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
