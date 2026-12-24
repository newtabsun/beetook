// Small panel on the live screen (Live settings → Diagnostics): where the time goes and what the audio is doing.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { voiceInfo } from '../../lib/liveAudio';
import { diagText, useDiag } from '../../lib/liveDiag';

export function DiagPanel({ onClose }: { onClose: () => void }) {
  const { summary } = useDiag();
  const [copied, setCopied] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 2000); return () => clearInterval(t); }, []);
  return (
    <View style={s.box} testID="diag-panel" pointerEvents="box-none">
      {(summary.length ? summary : [`Audio  ${voiceInfo()}`]).map((l) => <Text key={l.split('  ')[0]} style={s.t}>{l}</Text>)}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
        <Pressable accessibilityLabel="Copy log" onPress={() => { void Clipboard.setStringAsync(diagText()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }} style={s.b}><Text style={s.bt}>{copied ? 'Copied' : 'Copy log'}</Text></Pressable>
        <Pressable accessibilityLabel="Close diagnostics" onPress={onClose} style={s.b}><Text style={s.bt}>Close</Text></Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { position: 'absolute', left: 10, right: 10, top: 128, backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: 10, padding: 10, zIndex: 60 },
  t: { color: '#B8F5C8', fontSize: 11, lineHeight: 16 },
  b: { backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  bt: { color: '#fff', fontSize: 11, fontWeight: '800' },
});
