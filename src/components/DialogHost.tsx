// In-app toast host: replaces browser alert()/Alert.alert with a mobile-styled card inside the phone frame.
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

type Toast = { id: number; title: string; message?: string };
let push: ((t: Omit<Toast, 'id'>) => void) | null = null;
let seq = 0;

export function showToast(title: string, message?: string) {
  if (push) push({ title, message });
}

export function DialogHost() {
  const [items, setItems] = useState<Toast[]>([]);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    push = (t) => setItems((x) => [...x.slice(-2), { ...t, id: ++seq }]);
    return () => { push = null; };
  }, []);
  useEffect(() => {
    if (!items.length) return;
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    const t = setTimeout(() => setItems((x) => x.slice(1)), 2600);
    return () => clearTimeout(t);
  }, [items, fade]);
  if (!items.length) return null;
  return (
    <View pointerEvents="box-none" style={s.wrap}>
      {items.map((t) => (
        <Animated.View key={t.id} style={[s.card, { opacity: fade }]} testID="app-toast">
          <Pressable onPress={() => setItems((x) => x.filter((y) => y.id !== t.id))}>
            <Text style={s.title}>{t.title}</Text>
            {!!t.message && <Text style={s.msg}>{t.message}</Text>}
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', top: 12, left: 12, right: 12, zIndex: 9999, gap: 8, alignItems: 'center' },
  card: { width: '100%', maxWidth: 380, backgroundColor: 'rgba(24,24,27,0.96)', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', paddingVertical: 10, paddingHorizontal: 14, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, elevation: 8 },
  title: { color: '#fff', fontWeight: '800', fontSize: 13 },
  msg: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 2 },
});
