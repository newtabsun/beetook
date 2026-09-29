// Groups: browse, join/leave, create, delete — backed by Supabase.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createGroup, deleteGroup, fetchGroups, myId, setGroupMembership, type Group } from '../../lib/api';
import { colors } from '../../theme';
import { Icon } from '../../components/Icons';

export function GroupsScreen({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<Group[] | null>(null);
  const [me, setMe] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const [g, id] = await Promise.all([fetchGroups(), myId()]); setList(g); setMe(id); setError(''); }
    catch (e) { setError((e as Error).message); setList((l) => l ?? []); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={s.pad}>
      <View style={s.head}><Pressable accessibilityLabel="Back" onPress={onBack} hitSlop={10}><Icon name="back" size={22} /></Pressable><Text style={s.h}>Groups</Text><View style={{ width: 20 }} /></View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={name} onChangeText={setName} placeholder="Group name" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <Pressable style={[s.btn, busy && { opacity: 0.5 }]} disabled={busy || !name.trim()}
          onPress={() => run(async () => { await createGroup(name); setName(''); })}><Text style={s.btnT}>Create</Text></Pressable>
      </View>
      {!!error && <Text style={s.err}>{error}</Text>}
      {list === null && <ActivityIndicator color={colors.primary} />}
      {list?.length === 0 && !error && <Text style={s.muted}>No groups yet. Create the first one.</Text>}
      {list?.map((g) => {
        const mine = g.owner_id === me;
        return (
          <View key={g.id} style={s.row}>
            <View style={{ flex: 1 }}><Text style={s.name}>{g.name}{mine ? ' · owner' : ''}</Text><Text style={s.muted}>{g.member_count.toLocaleString('en-US')} members</Text></View>
            {mine
              ? <Pressable disabled={busy} onPress={() => run(() => deleteGroup(g.id))}><Text style={{ color: '#E53935', fontWeight: '800' }}>Delete</Text></Pressable>
              : <Pressable disabled={busy} style={g.joined ? s.outline : s.btn} onPress={() => run(() => setGroupMembership(g.id, !g.joined))}>
                  <Text style={g.joined ? s.outlineT : s.btnT}>{g.joined ? 'Joined' : 'Join'}</Text>
                </Pressable>}
          </View>
        );
      })}
    </ScrollView>
  );
}

export const s = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h: { color: '#fff', fontWeight: '900', fontSize: 18 },
  input: { flex: 1, backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 12, paddingHorizontal: 12, minHeight: 42 },
  btn: { backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', borderRadius: 99, paddingHorizontal: 16, paddingVertical: 10 },
  outlineT: { color: '#fff', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#161616' },
  name: { color: '#fff', fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  err: { color: '#FF6B6B', fontWeight: '700' },
});
