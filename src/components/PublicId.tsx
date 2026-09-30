import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, Text, type TextStyle } from 'react-native';

/** Public numeric ID; falls back to a stable 8-digit number derived from the user UUID until the DB column exists. */
export const publicIdOf = (p: { id: string; public_id?: number | string | null }) =>
  String(p.public_id ?? 10000000 + (parseInt(p.id.replace(/-/g, '').slice(0, 8), 16) % 90000000));

export function PublicId({ p, style }: { p: { id: string; public_id?: number | string | null }; style?: TextStyle }) {
  const [copied, setCopied] = useState(false);
  const id = publicIdOf(p);
  return (
    <Pressable accessibilityLabel="Copy ID" hitSlop={8} onPress={() => { void Clipboard.setStringAsync(id); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
      <Text style={[{ color: 'rgba(255,255,255,0.55)', fontSize: 12, textAlign: 'center', marginTop: 2 }, style]}>{copied ? 'ID copied ✓' : `ID: ${id}  ⧉`}</Text>
    </Pressable>
  );
}
