import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';
import { getDeviceId } from './deviceId';
import type { AiHostMessage } from './types';

export interface AiHostConversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: AiHostMessage[];
}

const PREFIX = 'beetook.aiHost.conversations:';
const MAX_CONVERSATIONS = 50;
const MAX_MESSAGES = 200;

/** Conversations are kept per signed-in user, or per device for guests. */
export async function historyOwner(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user.id) return `u:${data.session.user.id}`;
  } catch {
    // fall back to the device
  }
  return `d:${await getDeviceId()}`;
}

function isConversation(c: unknown): c is AiHostConversation {
  const x = c as AiHostConversation | null;
  return !!x && typeof x.id === 'string' && Array.isArray(x.messages) && typeof x.updatedAt === 'number';
}

export async function loadConversations(owner: string): Promise<AiHostConversation[]> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + owner);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter(isConversation).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Inserts or replaces a conversation (newest first). Writes are serialized. */
export function saveConversation(owner: string, conv: AiHostConversation): Promise<AiHostConversation[]> {
  const run = queue.then(async () => {
    const rest = (await loadConversations(owner)).filter((c) => c.id !== conv.id);
    const next = [{ ...conv, messages: conv.messages.slice(-MAX_MESSAGES) }, ...rest].slice(0, MAX_CONVERSATIONS);
    await AsyncStorage.setItem(PREFIX + owner, JSON.stringify(next));
    return next;
  });
  queue = run.catch(() => undefined);
  return run;
}

export function titleOf(messages: AiHostMessage[]): string {
  const first = messages.find((m) => m.role === 'user' && m.text.trim());
  const t = (first?.text ?? 'New conversation').trim().replace(/\s+/g, ' ');
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}
