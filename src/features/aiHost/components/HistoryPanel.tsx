import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { AiHostMessage } from '../types';
import type { AiHostConversation } from '../history';
import { ArrowLeftIcon, PlusIcon, SendIcon } from './Icons';

interface HistoryPanelProps {
  visible: boolean;
  conversations: AiHostConversation[];
  activeId: string;
  messages: AiHostMessage[];
  isThinking: boolean;
  errorText: string | null;
  onClose: () => void;
  onOpen: (c: AiHostConversation) => void;
  onNew: () => void;
  onSend: (text: string) => void;
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Full-screen conversation history: list of past chats, tap one to read it in full and continue it. */
export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  visible,
  conversations,
  activeId,
  messages,
  isThinking,
  errorText,
  onClose,
  onOpen,
  onNew,
  onSend,
}) => {
  const [mode, setMode] = useState<'list' | 'chat'>('list');
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  const close = () => {
    setMode('list');
    onClose();
  };
  const send = () => {
    const t = draft.trim();
    if (!t || isThinking) return;
    setDraft('');
    onSend(t);
  };
  const title = conversations.find((c) => c.id === activeId)?.title ?? 'Conversation';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => (mode === 'chat' ? setMode('list') : close())}
    >
      <View style={styles.root}>
        {mode === 'list' ? (
          <>
            <View style={styles.header}>
              <Pressable onPress={close} accessibilityLabel="Back" style={styles.iconBtn}>
                <ArrowLeftIcon size={22} color="#ffffff" />
              </Pressable>
              <Text style={styles.title}>Conversation history</Text>
              <Pressable
                onPress={() => {
                  onNew();
                  close();
                }}
                accessibilityLabel="New conversation"
                style={styles.newBtn}
              >
                <PlusIcon size={16} color="#121214" />
                <Text style={styles.newBtnText}>New</Text>
              </Pressable>
            </View>
            <FlatList
              data={conversations}
              keyExtractor={(c) => c.id}
              contentContainerStyle={styles.list}
              ListEmptyComponent={<Text style={styles.empty}>No conversations yet. Talk to Desu to start one.</Text>}
              renderItem={({ item }) => {
                const last = item.messages[item.messages.length - 1];
                return (
                  <Pressable
                    onPress={() => {
                      onOpen(item);
                      setMode('chat');
                    }}
                    style={[styles.item, item.id === activeId && styles.itemActive]}
                  >
                    <View style={styles.itemTop}>
                      <Text numberOfLines={1} style={styles.itemTitle}>{item.title}</Text>
                      <Text style={styles.itemDate}>{fmt(item.updatedAt)}</Text>
                    </View>
                    {last ? (
                      <Text numberOfLines={2} style={styles.itemPreview}>
                        {last.role === 'assistant' ? 'Desu: ' : 'You: '}
                        {last.text}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </>
        ) : (
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.header}>
              <Pressable onPress={() => setMode('list')} accessibilityLabel="Back to history" style={styles.iconBtn}>
                <ArrowLeftIcon size={22} color="#ffffff" />
              </Pressable>
              <Text numberOfLines={1} style={[styles.title, styles.flex]}>{title}</Text>
            </View>
            <ScrollView
              ref={scrollRef}
              style={styles.flex}
              contentContainerStyle={styles.chat}
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            >
              {messages.length === 0 && <Text style={styles.empty}>Type a message to continue this conversation.</Text>}
              {messages.map((m) => (
                <View key={m.id} style={[styles.bubble, m.role === 'user' ? styles.userBubble : styles.desuBubble]}>
                  <Text style={m.role === 'user' ? styles.userText : styles.desuText}>{m.text}</Text>
                </View>
              ))}
              {isThinking && (
                <View style={[styles.bubble, styles.desuBubble, styles.thinking]}>
                  <ActivityIndicator size="small" color="#fbbf24" />
                  <Text style={styles.desuText}>Desu is thinking...</Text>
                </View>
              )}
              {!!errorText && !isThinking && <Text style={styles.error}>{errorText}</Text>}
            </ScrollView>
            <View style={styles.inputRow}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Continue the conversation..."
                placeholderTextColor="rgba(255,255,255,0.45)"
                returnKeyType="send"
                onSubmitEditing={send}
                style={styles.input}
              />
              <Pressable
                onPress={send}
                disabled={!draft.trim() || isThinking}
                accessibilityLabel="Send"
                style={[styles.sendBtn, (!draft.trim() || isThinking) && styles.disabled]}
              >
                <SendIcon size={17} color="#121214" />
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0d0e11',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 44,
  },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  title: { flex: 1, color: '#ffffff', fontSize: 17, fontWeight: '700' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fbbf24',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  newBtnText: { color: '#121214', fontWeight: '800', fontSize: 13 },
  list: { padding: 14, gap: 10 },
  empty: { color: 'rgba(255,255,255,0.55)', textAlign: 'center', marginTop: 40, fontSize: 13 },
  item: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 6,
  },
  itemActive: { borderColor: 'rgba(251,191,36,0.5)' },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemTitle: { flex: 1, color: '#ffffff', fontSize: 14, fontWeight: '700' },
  itemDate: { color: 'rgba(255,255,255,0.45)', fontSize: 11 },
  itemPreview: { color: 'rgba(255,255,255,0.65)', fontSize: 12, lineHeight: 17 },
  chat: { padding: 14, gap: 10 },
  bubble: { maxWidth: '85%', borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  userBubble: { alignSelf: 'flex-end', backgroundColor: '#fbbf24' },
  desuBubble: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.09)' },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  userText: { color: '#121214', fontSize: 14, lineHeight: 20 },
  desuText: { color: '#fde68a', fontSize: 14, lineHeight: 20 },
  error: { color: '#fca5a5', fontSize: 13, textAlign: 'center' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  input: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fbbf24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
});
