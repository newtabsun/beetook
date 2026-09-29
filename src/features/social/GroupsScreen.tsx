// Groups (port of GroupsView): browse, join/leave, create — persisted locally.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../../theme';

interface Group { id: string; name: string; members: number; joined: boolean; mine?: boolean }
const KEY = 'beetook_groups_v1';
const SEED: Group[] = [
  { id: 'g1', name: 'Addis Dancers', members: 12400, joined: false },
  { id: 'g2', name: 'Ethio Food Lovers', members: 8300, joined: true },
  { id: 'g3', name: 'Car Racing Club', members: 5100, joined: false },
  { id: 'g4', name: 'Creators Hub', members: 21800, joined: false },
];

export function GroupsScreen({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<Group[]>(SEED);
  const [name, setName] = useState('');
  useEffect(() => { AsyncStorage.getItem(KEY).then((r) => { if (r) try { setList(JSON.parse(r)); } catch { /* ignore */ } }); }, []);
  const save = (l: Group[]) => { setList(l); void AsyncStorage.setItem(KEY, JSON.stringify(l)); };
  const create = () => {
    if (!name.trim()) return;
    save([{ id: `g${Date.now()}`, name: name.trim(), members: 1, joined: true, mine: true }, ...list]);
    setName('');
  };
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <View style={s.head}><Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable><Text style={s.h}>Groups</Text><View style={{ width: 20 }} /></View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={name} onChangeText={setName} placeholder="New group name" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <Pressable style={s.btn} onPress={create}><Text style={s.btnT}>Create</Text></Pressable>
      </View>
      {list.map((g) => (
        <View key={g.id} style={s.row}>
          <View style={{ flex: 1 }}><Text style={s.name}>{g.name}{g.mine ? ' · owner' : ''}</Text><Text style={s.muted}>{g.members.toLocaleString('en-US')} members</Text></View>
          {g.mine
            ? <Pressable onPress={() => save(list.filter((x) => x.id !== g.id))}><Text style={{ color: '#E53935', fontWeight: '800' }}>Delete</Text></Pressable>
            : <Pressable style={g.joined ? s.outline : s.btn} onPress={() => save(list.map((x) => x.id === g.id ? { ...x, joined: !x.joined, members: x.members + (x.joined ? -1 : 1) } : x))}>
                <Text style={g.joined ? s.outlineT : s.btnT}>{g.joined ? 'Joined' : 'Join'}</Text>
              </Pressable>}
        </View>
      ))}
    </ScrollView>
  );
}

export const s = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h: { color: '#fff', fontWeight: '900', fontSize: 18 },
  input: { flex: 1, backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 12, paddingHorizontal: 12 },
  btn: { backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', borderRadius: 99, paddingHorizontal: 16, paddingVertical: 10 },
  outlineT: { color: '#fff', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#161616' },
  name: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
});
