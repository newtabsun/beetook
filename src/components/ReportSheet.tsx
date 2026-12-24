// One report form for the whole app: live, group, group message, private chat and video. Everything lands in Admin panel → Reports.
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { sendReport, type ReportKind } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { colors } from '../theme';
import { AppModal } from './AppModal';
import { showToast } from './DialogHost';
import { Icon } from './Icons';

const REASONS = ['Nudity or sexual content', 'Child safety', 'Violence or dangerous acts', 'Hate or harassment', 'Scam or fraud', 'Spam', 'False information', 'Other'];
const TITLE: Record<ReportKind, string> = { live: 'Report live', group: 'Report group', group_message: 'Report message', chat: 'Report chat', video: 'Report video', buzz: 'Report Buzz' };

export function ReportSheet({ kind, target, name, onClose }: { kind: ReportKind; target: string; name?: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async () => {
    if (!reason || busy) return;
    if (reason === 'Other' && !details.trim()) { setErr('Please write what is wrong.'); return; }
    setBusy(true); setErr('');
    try {
      await sendReport(kind, target, reason, details.trim());
      onClose();
      setTimeout(() => showToast('Report sent', 'Thank you. Our team will review it.'), 350);
    } catch (e) { setErr(friendlyError(e)); setBusy(false); }
  };
  return (
    <AppModal onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close report" style={{ flex: 1 }} onPress={onClose} />
      <View style={s.sheet} testID="report-sheet">
        <View style={s.grab} />
        <Text style={s.h}>{TITLE[kind]}</Text>
        <Text style={s.sub} numberOfLines={2}>{name ? `${name} · ` : ''}They will not know who reported.</Text>
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {REASONS.map((r) => (
            <Pressable key={r} accessibilityRole="radio" accessibilityState={{ checked: reason === r }} onPress={() => { setReason(r); setErr(''); }} style={s.row}>
              <Text style={s.rowT}>{r}</Text>
              <View style={[s.dot, reason === r && s.dotOn]}>{reason === r && <Icon name="check" size={12} color="#000" strokeWidth={3} />}</View>
            </Pressable>
          ))}
          <TextInput value={details} onChangeText={setDetails} multiline maxLength={1000} placeholder={reason === 'Other' ? 'What is wrong?' : 'More details (optional)'} placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
          {kind === 'chat' && <Text style={s.note}>The last 20 messages of this chat are sent with the report so our team can review them.</Text>}
        </ScrollView>
        {!!err && <Text style={s.err}>{err}</Text>}
        <Pressable accessibilityLabel="Send report" disabled={!reason || busy} onPress={() => void send()} style={[s.btn, (!reason || busy) && { opacity: 0.45 }]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnT}>Send report</Text>}
        </Pressable>
        <Pressable onPress={onClose} style={s.cancel}><Text style={s.cancelT}>Cancel</Text></Pressable>
      </View>
    </AppModal>
  );
}

const s = StyleSheet.create({
  sheet: { backgroundColor: '#161616', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 20, maxHeight: '88%' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 12 },
  h: { color: '#fff', fontSize: 17, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 3, marginBottom: 8 },
  row: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  rowT: { color: '#fff', fontSize: 14, fontWeight: '700' },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  input: { marginTop: 12, minHeight: 64, maxHeight: 110, borderRadius: 12, padding: 12, color: '#fff', backgroundColor: 'rgba(255,255,255,0.08)', textAlignVertical: 'top' },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 8 },
  err: { color: '#FF6B6B', fontSize: 13, fontWeight: '700', marginTop: 8 },
  btn: { height: 48, borderRadius: 24, marginTop: 12, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontWeight: '900', fontSize: 15 },
  cancel: { height: 40, alignItems: 'center', justifyContent: 'center' },
  cancelT: { color: 'rgba(255,255,255,0.7)', fontWeight: '800' },
});
