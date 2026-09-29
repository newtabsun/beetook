import { Image, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../../theme';

const CANVAS_W = 1080;
const CANVAS_H = 1920;

/** Web fallback: Skia themes are Android-only, show the first frame instead. */
export function Theme105Stage({ sources, width }: {
  sources: string[]; themeId: number; seconds: number; width: number; playing?: boolean;
}) {
  const height = (width * CANVAS_H) / CANVAS_W;
  return (
    <View style={[styles.box, { width, height }]}>
      {sources[0] ? <Image source={{ uri: sources[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      <Text style={styles.badge}>Theme effects: Android only</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#000', overflow: 'hidden', justifyContent: 'flex-end' },
  badge: { color: colors.foreground, backgroundColor: 'rgba(0,0,0,0.6)', padding: 6, fontSize: 12, textAlign: 'center' },
});
