import { reportFatal, setStage, withTimeout } from '../../components/CrashGuard';
// Supabase auth UI mirroring app/frontend/src/pages/Auth.tsx (login / register / forgot).
import type { Session } from '@supabase/supabase-js';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { supabase, T } from '../../lib/supabase';

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setStage('getSession…');
    withTimeout(supabase.auth.getSession(), 'supabase.auth.getSession')
      .then(({ data }) => { setSession(data.session); setStage('ready'); })
      .catch((e) => reportFatal(e))
      .finally(() => setLoading(false));
    const { data } = supabase.auth.onAuthStateChange((_e, sess) => setSession(sess));
    return () => data.subscription.unsubscribe();
  }, []);
  return { session, loading, signOut: () => supabase.auth.signOut() };
}

const O = '#FFA500';
const ic = 'rgba(255,255,255,0.4)';
const Icon = ({ d, children }: { d?: string; children?: ReactNode }) => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={ic} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {d ? <Path d={d} /> : null}{children}
  </Svg>
);
const UserIcon = () => <Icon><Circle cx={12} cy={8} r={5} /><Path d="M20 21a8 8 0 0 0-16 0" /></Icon>;
const PhoneIcon = () => <Icon d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />;
const MailIcon = () => <Icon><Rect x={2} y={4} width={20} height={16} rx={2} /><Path d="m22 7-10 5L2 7" /></Icon>;
const LockIcon = () => <Icon><Rect x={3} y={11} width={18} height={11} rx={2} /><Path d="M7 11V7a5 5 0 0 1 10 0v4" /></Icon>;
const EyeIcon = ({ off }: { off: boolean }) => off
  ? <Icon d="M9.9 4.2A10 10 0 0 1 22 12a13 13 0 0 1-1.7 2.7M6.6 6.6A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M14.1 14.1a3 3 0 1 1-4.2-4.2" />
  : <Icon><Path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><Circle cx={12} cy={12} r={3} /></Icon>;

type Mode = 'login' | 'register' | 'forgot';
type Key = 'username' | 'phone' | 'email' | 'password' | 'confirm' | 'identifier';
const EMPTY: Record<Key, string> = { username: '', phone: '', email: '', password: '', confirm: '', identifier: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9\s-]{9,15}$/;

function Field({ label, icon, error, right, value, onChange, placeholder, secure, kb, extra }: {
  label: string; icon: ReactNode; error?: string; right?: ReactNode; value: string; onChange: (v: string) => void;
  placeholder: string; secure?: boolean; kb?: 'email-address' | 'phone-pad'; extra?: ReactNode;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View>
      <View style={st.labelRow}><Text style={st.label}>{label}</Text></View>
      <View>
        <View style={st.iconL}>{icon}</View>
        <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="rgba(255,255,255,0.3)"
          secureTextEntry={secure} keyboardType={kb} autoCapitalize="none" onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          style={[st.input, right ? { paddingRight: 44 } : null]} />
        {right ? <View style={st.iconR}>{right}</View> : null}
      </View>
      {error ? <Text style={st.err}>{error}</Text> : null}
      {extra ? <View style={{ alignItems: 'flex-end', marginTop: 8 }}>{extra}</View> : null}
    </View>
  );
}

export function AuthScreen({ onBack, session }: { onBack?: () => void; session: ReturnType<typeof useSession> }) {
  const [mode, setMode] = useState<Mode>('login');
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Key | 'form', string>>>({});
  const [showPass, setShowPass] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  const set = (k: Key) => (v: string) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined, form: undefined })); };
  const switchMode = (m: Mode) => { setMode(m); setErrors({}); setSent(false); setInfo(''); };

  const validate = () => {
    const e: Partial<Record<Key, string>> = {};
    if (mode === 'register') {
      if (form.username.trim().length < 3) e.username = 'Username needs at least 3 characters';
      if (!PHONE.test(form.phone.trim())) e.phone = 'Enter a valid phone number (e.g. +251 9…)';
      if (!EMAIL.test(form.email.trim())) e.email = 'Enter a valid email address';
      if (form.password.length < 6) e.password = 'Password must be 6+ characters';
      if (form.confirm !== form.password) e.confirm = 'Passwords do not match';
    } else if (mode === 'login') {
      if (!EMAIL.test(form.identifier.trim()) && !PHONE.test(form.identifier.trim())) e.identifier = 'Enter your phone number or email';
      if (form.password.length < 6) e.password = 'Password must be 6+ characters';
    } else if (!EMAIL.test(form.identifier.trim())) e.identifier = 'Enter the email of your account';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  // Phone login resolves the account email through the profile's phone column.
  const resolveEmail = async (id: string) => {
    if (EMAIL.test(id)) return id;
    const { data } = await supabase.rpc('app_9e1318caf6_login_email', { p_phone: id.replace(/[\s-]/g, '') });
    return (data as string | null) ?? null;
  };

  const submit = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(form.identifier.trim());
        if (error) throw error;
        setSent(true);
      } else if (mode === 'register') {
        const username = form.username.trim();
        const { data: taken } = await supabase.from(T.profiles).select('id').ilike('username', username).maybeSingle();
        if (taken) { setErrors({ username: 'This username is taken' }); return; }
        const phone = form.phone.replace(/[\s-]/g, '');
        const email = form.email.trim();
        const { data, error } = await supabase.auth.signUp({ email, password: form.password, options: { data: { username, phone } } });
        if (error) throw error;
        if (data.user && data.session) {
          await supabase.from(T.profiles).upsert({ id: data.user.id, username, display_name: username, phone });
          onBack?.();
        } else setInfo('Check your email to confirm your account, then log in.');
      } else {
        const email = await resolveEmail(form.identifier.trim());
        if (!email) { setErrors({ identifier: 'No account found for this phone number' }); return; }
        const { error } = await supabase.auth.signInWithPassword({ email, password: form.password });
        if (error) throw error;
        onBack?.();
      }
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : 'Something went wrong' });
    } finally { setBusy(false); }
  };

  const guest = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signInAnonymously();
    setBusy(false);
    if (error) setErrors({ form: `Guest mode unavailable: ${error.message}` });
  };

  if (session.session && onBack) {
    return (
      <View style={st.root}>
        <Text style={st.h1}>Account</Text>
        <Pressable style={st.outline} onPress={() => void session.signOut()}><Text style={st.outlineT}>Log out</Text></Pressable>
        <Pressable onPress={onBack}><Text style={st.guest}>Back</Text></Pressable>
      </View>
    );
  }

  const tab = (m: Mode, label: string) => (
    <Pressable onPress={() => switchMode(m)} style={[st.tab, mode === m && st.tabOn]}>
      <Text style={[st.tabT, mode === m && st.tabTOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={{ flex: 1, backgroundColor: '#000' }} contentContainerStyle={st.root} keyboardShouldPersistTaps="handled">
      <View pointerEvents="none" style={st.glow} />
      <View style={st.brandRow}>
        <Image source={require('../../../assets/logo.png')} style={{ width: 36, height: 36 }} resizeMode="contain" />
        <Text style={st.brand}>Bee<Text style={{ color: O }}>Took</Text></Text>
      </View>
      <Text style={st.h1}>{mode === 'login' ? 'Welcome back' : mode === 'register' ? 'Join the hive' : 'Reset your password'}</Text>
      <Text style={st.sub}>{mode === 'login' ? 'Log in to keep watching and creating.' : mode === 'register' ? 'Create reels, go live, and grow your audience.' : "We'll send a reset link to your account."}</Text>
      <View style={st.tabs}>{tab('login', 'Log in')}{tab('register', 'Sign up')}</View>

      {mode === 'forgot' && sent ? (
        <View style={st.sentBox}>
          <Text style={{ fontSize: 36, color: O, textAlign: 'center' }}>Done</Text>
          <Text style={st.sentT}>Check your inbox</Text>
          <Text style={st.sentS}>A password reset link was sent to <Text style={{ color: O, fontWeight: '700' }}>{form.identifier}</Text>.</Text>
          <Pressable style={st.outline} onPress={() => switchMode('login')}><Text style={st.outlineT}>Back to login</Text></Pressable>
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          {mode === 'register' && (<>
            <Field label="Username" icon={<UserIcon />} placeholder="your_name" value={form.username} onChange={set('username')} error={errors.username} />
            <Field label="Phone number" icon={<PhoneIcon />} placeholder="+251 9…" kb="phone-pad" value={form.phone} onChange={set('phone')} error={errors.phone} />
            <Field label="Email" icon={<MailIcon />} placeholder="you@example.com" kb="email-address" value={form.email} onChange={set('email')} error={errors.email} />
          </>)}
          {mode !== 'register' && (
            <Field label={mode === 'forgot' ? 'Email' : 'Phone number or email'} icon={<MailIcon />} placeholder={mode === 'forgot' ? 'you@example.com' : 'you@example.com or +251 9…'}
              value={form.identifier} onChange={set('identifier')} error={errors.identifier} />
          )}
          {mode !== 'forgot' && (
            <Field label="Password" icon={<LockIcon />} placeholder="••••••••" secure={!showPass} value={form.password} onChange={set('password')} error={errors.password}
              right={<Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8} accessibilityLabel={showPass ? 'Hide password' : 'Show password'}><EyeIcon off={showPass} /></Pressable>}
              extra={mode === 'login' ? <Pressable onPress={() => switchMode('forgot')}><Text style={st.forgot}>Forgot password?</Text></Pressable> : undefined} />
          )}
          {mode === 'register' && (
            <Field label="Confirm password" icon={<LockIcon />} placeholder="Repeat your password" secure={!showPass} value={form.confirm} onChange={set('confirm')} error={errors.confirm} />
          )}
          {errors.form ? <Text style={st.err}>{errors.form}</Text> : null}
          {info ? <Text style={[st.err, { color: '#22C55E' }]}>{info}</Text> : null}
          <Pressable disabled={busy} onPress={() => void submit()} style={({ pressed }) => [st.primary, (busy || pressed) && { opacity: 0.8 }]}>
            {busy ? <ActivityIndicator color="#000" /> : <Text style={st.primaryT}>{mode === 'login' ? 'Log in' : mode === 'register' ? 'Create account' : 'Send reset link'}</Text>}
          </Pressable>
          {mode === 'forgot' && <Pressable onPress={() => switchMode('login')}><Text style={st.guest}>Back to login</Text></Pressable>}
        </View>
      )}

      <Pressable onPress={() => void guest()}><Text style={[st.guest, { marginTop: 32 }]}>Continue as guest</Text></Pressable>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  root: { paddingHorizontal: 24, paddingTop: 56, paddingBottom: 40, backgroundColor: '#000', flexGrow: 1 },
  glow: { position: 'absolute', top: -96, alignSelf: 'center', width: 256, height: 256, borderRadius: 128, backgroundColor: 'rgba(255,165,0,0.12)' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 32 },
  brand: { color: '#fff', fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  h1: { color: '#fff', fontSize: 30, fontWeight: '800', lineHeight: 36 },
  sub: { color: 'rgba(255,255,255,0.5)', fontSize: 14, marginTop: 4, marginBottom: 24 },
  tabs: { flexDirection: 'row', gap: 4, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 999, padding: 4, marginBottom: 24 },
  tab: { flex: 1, borderRadius: 999, paddingVertical: 8, alignItems: 'center' },
  tabOn: { backgroundColor: O },
  tabT: { color: 'rgba(255,255,255,0.6)', fontSize: 14, fontWeight: '600' },
  tabTOn: { color: '#000', fontWeight: '800' },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600' },
  forgot: { color: O, fontSize: 12, fontWeight: '700' },
  input: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.05)', paddingLeft: 36, paddingRight: 12, color: '#fff', fontSize: 14 },
  iconL: { position: 'absolute', left: 12, top: 14, zIndex: 1 },
  iconR: { position: 'absolute', right: 12, top: 14, zIndex: 1 },
  err: { color: '#F87171', fontSize: 12, fontWeight: '500', marginTop: 4 },
  primary: { height: 44, borderRadius: 12, backgroundColor: O, alignItems: 'center', justifyContent: 'center' },
  primaryT: { color: '#000', fontSize: 14, fontWeight: '800' },
  outline: { marginTop: 16, height: 40, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  outlineT: { color: '#fff', fontWeight: '600' },
  guest: { color: 'rgba(255,255,255,0.5)', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  sentBox: { borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,165,0,0.3)', backgroundColor: 'rgba(255,165,0,0.1)', padding: 24, alignItems: 'center' },
  sentT: { color: '#fff', fontWeight: '700', fontSize: 14, marginTop: 8 },
  sentS: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 4, textAlign: 'center' },
});
