// Auth UI (port of pages/Auth.tsx). No backend yet (D-07): stores a local guest session only.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { s } from '../social/GroupsScreen';

const KEY = 'beetook_session_v1';
export function useSession() {
  const [user, setUser] = useState<string | null>(null);
  useEffect(() => { AsyncStorage.getItem(KEY).then(setUser); }, []);
  return {
    user,
    signIn: (name: string) => { setUser(name); void AsyncStorage.setItem(KEY, name); },
    signOut: () => { setUser(null); void AsyncStorage.removeItem(KEY); },
  };
}

export function AuthScreen({ onBack, session }: { onBack: () => void; session: ReturnType<typeof useSession> }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const submit = () => {
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Valid email required');
    if (pw.length < 6) return setErr('Password must be at least 6 characters');
    setErr('');
    session.signIn(email.split('@')[0]);
    onBack();
  };
  return (
    <View style={s.pad}>
      <View style={s.head}><Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable><Text style={s.h}>{mode === 'in' ? 'Sign in' : 'Create account'}</Text><View style={{ width: 20 }} /></View>
      {session.user ? (<>
        <Text style={s.name}>Signed in as {session.user}</Text>
        <Pressable style={s.outline} onPress={session.signOut}><Text style={s.outlineT}>Sign out</Text></Pressable>
      </>) : (<>
        <TextInput value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="rgba(255,255,255,0.4)" style={[s.input, { flex: 0, padding: 12 }]} />
        <TextInput value={pw} onChangeText={setPw} placeholder="Password" secureTextEntry placeholderTextColor="rgba(255,255,255,0.4)" style={[s.input, { flex: 0, padding: 12 }]} />
        {!!err && <Text style={{ color: '#E53935' }}>{err}</Text>}
        <Pressable style={s.btn} onPress={submit}><Text style={s.btnT}>{mode === 'in' ? 'Sign in' : 'Sign up'}</Text></Pressable>
        <Pressable onPress={() => setMode(mode === 'in' ? 'up' : 'in')}><Text style={[s.muted, { textAlign: 'center' }]}>{mode === 'in' ? 'No account? Sign up' : 'Have an account? Sign in'}</Text></Pressable>
        <Text style={[s.muted, { textAlign: 'center' }]}>Local session only — server auth arrives with backend (D-07).</Text>
      </>)}
    </View>
  );
}
