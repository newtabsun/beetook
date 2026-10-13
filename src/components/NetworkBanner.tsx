import { StyleSheet, Text, View } from 'react-native';
import { useNetwork } from '../lib/network';

/** Offline / slow-connection banner. Absolute when `top` is given, inline otherwise. */
export function NetworkBanner({ top }: { top?: number }) {
  const n = useNetwork();
  if (n.online && !n.slow) return null;
  return (
    <View testID="network-banner" pointerEvents="none" style={[s.b, top !== undefined && { position: 'absolute', top, left: 12, right: 12 }, n.online ? s.slow : s.off]}>
      <Text style={s.t}>{n.online ? 'Slow connection — videos may play in lower quality' : "You're offline — loaded videos still play. We'll reconnect automatically."}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  b: { borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, zIndex: 50 },
  off: { backgroundColor: 'rgba(229,57,53,0.92)' },
  slow: { backgroundColor: 'rgba(255,165,0,0.92)' },
  t: { color: '#fff', fontWeight: '800', fontSize: 12, textAlign: 'center' },
});
