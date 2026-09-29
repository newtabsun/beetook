// Supabase email/password auth with persisted session.
import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { supabase } from '../../lib/supabase';
import { s } from '../social/GroupsScreen';

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_e, sess) => setSession(sess));
    return () => data.subscription.unsubscribe();
  }, []);
  return { session, loading, signOut: () => supabase.auth.signOut() };
}

export function AuthScreen({ onBack, session }: { onBack?: () => void; session: ReturnType<typeof useSession> }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('ትክክለኛ email ያስገቡ');
    if (pw.length < 6) return setErr('Password ቢያንስ 6 ፊደል መሆን አለበት');
    setErr(''); setInfo(''); setBusy(true);
    const creds = { email: email.trim(), password: pw };
    const r = mode === 'in' ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
    setBusy(false);
    if (r.error) return setErr(r.error.message);
    if (mode === 'up' && !r.data.session) setInfo('ማረጋገጫ email ተልኳል። ካረጋገጡ በኋላ ይግቡ።');
    else onBack?.();
  };

  return (
    <View style={s.pad}>
      <View style={s.head}>
        {onBack ? <Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable> : <View style={{ width: 20 }} />}
        <Text style={s.h}>{session.session ? 'Account' : mode === 'in' ? 'ግባ' : 'መለያ ፍጠር'}</Text><View style={{ width: 20 }} />
      </View>
      {session.session ? (<>
        <Text style={s.name}>ገብተዋል</Text>
        <Pressable style={s.outline} onPress={() => void session.signOut()}><Text style={s.outlineT}>ውጣ</Text></Pressable>
      </>) : (<>
        <TextInput value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="rgba(255,255,255,0.4)" style={[s.input, { flex: 0, padding: 12 }]} />
        <TextInput value={pw} onChangeText={setPw} placeholder="Password" secureTextEntry placeholderTextColor="rgba(255,255,255,0.4)" style={[s.input, { flex: 0, padding: 12 }]} />
        {!!err && <Text style={{ color: '#E53935' }}>{err}</Text>}
        {!!info && <Text style={{ color: '#22C55E' }}>{info}</Text>}
        <Pressable disabled={busy} style={[s.btn, busy && { opacity: 0.5 }]} onPress={() => void submit()}>
          {busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>{mode === 'in' ? 'ግባ' : 'ተመዝገብ'}</Text>}
        </Pressable>
        <Pressable onPress={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>
          <Text style={[s.muted, { textAlign: 'center' }]}>{mode === 'in' ? 'መለያ የለዎትም? ተመዝገቡ' : 'መለያ አለዎት? ይግቡ'}</Text>
        </Pressable>
      </>)}
    </View>
  );
}
