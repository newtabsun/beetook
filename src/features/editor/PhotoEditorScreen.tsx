// Photo slideshow editor: pick one of 105 themes (by category) + slide duration, live preview.
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors } from '../../theme';
import { DEFAULT_THEME_ID, SLIDE_SECONDS, type MediaEdit } from './edit';
import { catLabel, THEME105_CATS, THEMES_105 } from './themes105';
import { Theme105Stage } from './themes105/Theme105Stage';

export function PhotoEditorScreen({ sources, initial, onDone, onCancel }: {
  sources: string[]; initial?: MediaEdit; onDone: (e: MediaEdit) => void; onCancel: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [themeId, setThemeId] = useState(initial?.themeId ?? DEFAULT_THEME_ID);
  const [seconds, setSeconds] = useState(initial?.seconds ?? 2);
  const [playing, setPlaying] = useState(true);
  const [cat, setCat] = useState(THEMES_105.find((t) => t.id === themeId)?.cat ?? THEME105_CATS[0]);
  const list = useMemo(() => THEMES_105.filter((t) => t.cat === cat), [cat]);
  const stageW = Math.min(width - 32, ((height * 0.48) * 720) / 1280);
  const current = THEMES_105.find((t) => t.id === themeId);

  return (
    <View style={s.root}>
      <View style={s.head}>
        <Pressable onPress={onCancel} hitSlop={10}><Text style={s.headT}>Cancel</Text></Pressable>
        <Text style={s.headT}>Slideshow · 105 themes</Text>
        <Pressable onPress={() => onDone({ themeId, seconds })} style={s.done}><Text style={s.doneT}>Done</Text></Pressable>
      </View>
      <Pressable style={s.stage} onPress={() => setPlaying(!playing)}>
        <Theme105Stage sources={sources} themeId={themeId} seconds={seconds} width={stageW} playing={playing} />
        {!playing && <Text style={s.paused}>▶</Text>}
      </Pressable>
      <Text style={s.name} numberOfLines={1}>#{themeId} · {current?.name}</Text>
      <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.row}>
        {THEME105_CATS.map((c) => (
          <Pressable key={c} onPress={() => setCat(c)} style={[s.chip, cat === c && s.on]}>
            <Text style={[s.chipT, cat === c && s.onT]}>{catLabel(c)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <FlatList horizontal data={list} keyExtractor={(t) => String(t.id)} showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }} contentContainerStyle={s.row}
        renderItem={({ item }) => (
          <Pressable onPress={() => setThemeId(item.id)} style={[s.theme, themeId === item.id && s.themeOn]}>
            <Text style={s.themeId}>#{item.id}</Text>
            <Text style={s.themeName} numberOfLines={2}>{item.name}</Text>
          </Pressable>
        )} />
      <View style={[s.row, { alignItems: 'center' }]}>
        <Text style={s.label}>Duration / photo</Text>
        {SLIDE_SECONDS.map((sec) => (
          <Pressable key={sec} onPress={() => setSeconds(sec)} style={[s.chip, seconds === sec && s.on]}>
            <Text style={[s.chipT, seconds === sec && s.onT]}>{sec}s</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  headT: { color: '#fff', fontWeight: '800', fontSize: 16 },
  done: { backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 6 },
  doneT: { color: '#000', fontWeight: '900' },
  stage: { alignItems: 'center', justifyContent: 'center' },
  paused: { position: 'absolute', color: '#fff', fontSize: 48 },
  name: { color: '#fff', textAlign: 'center', fontWeight: '700', marginTop: 8 },
  row: { paddingHorizontal: 12, paddingVertical: 6, gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipT: { color: '#fff', fontWeight: '700', fontSize: 12 },
  on: { backgroundColor: colors.primary },
  onT: { color: '#000' },
  theme: { width: 110, padding: 8, borderRadius: 12, backgroundColor: '#1c1c1c', borderWidth: 2, borderColor: 'transparent' },
  themeOn: { borderColor: colors.primary },
  themeId: { color: colors.primary, fontWeight: '900', fontSize: 11 },
  themeName: { color: '#fff', fontSize: 11 },
  label: { color: 'rgba(255,255,255,0.6)', fontWeight: '700', fontSize: 12 },
});
