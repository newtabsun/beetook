// Who is signed in on this phone, read straight from storage. The login library answers "nobody" when the one-hour access
// token has run out and there is no internet to renew it. The person is still signed in: the session is kept in storage and
// renewed as soon as the connection is back. Everything that must work offline asks here.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { SUPABASE_URL } from './supabase';

const KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

/** The saved session (its access token may be expired), or null when the person signed out or never signed in. */
export async function storedSession(): Promise<Session | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const s = raw ? JSON.parse(raw) as Session : null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch { return null; }
}

export const storedUserId = async (): Promise<string | null> => (await storedSession())?.user.id ?? null;
