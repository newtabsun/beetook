import { AppModal } from '../../components/AppModal';
import { notify } from '../../lib/notify';
// Gift / Boost / Post-options sheets. Coin changes happen only in server RPCs.
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { BOOST_OPTIONS, GIFTS, boostPost, fetchSoundPosts, getWallet, reportPost, sendGift, type Post } from '../../lib/api';
import { colors } from '../../theme';
import { Icon, type IconName } from '../../components/Icons';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <AppModal onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}><Text style={s.title}>{title}</Text>{children}</View>
    </AppModal>
  );
}

function useCoins() {
  const [coins, setCoins] = useState<number | null>(null);
  useEffect(() => { getWallet().then(setCoins).catch(() => setCoins(null)); }, []);
  return [coins, setCoins] as const;
}

export function GiftSheet({ recipient, roomId, onClose, onSent }: { recipient: string; roomId?: string; onClose: () => void; onSent?: (label: string) => void }) {
  const [coins, setCoins] = useCoins();
  const [gift, setGift] = useState<string>(GIFTS[0].id);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const g = GIFTS.find((x) => x.id === gift)!;
  const send = async () => {
    setBusy(true);
    try { const r = await sendGift(recipient, gift, qty, roomId); setCoins(r.coins); onSent?.(`${g.name} x${qty}`); notify('Gift sent', `${r.spent} coins`); onClose(); }
    catch (e) { notify('Error', (e as Error).message); }
    setBusy(false);
  };
  return (
    <Sheet title="Send gift" onClose={onClose}>
      <Text style={s.muted}>Balance: {coins ?? '…'} coins</Text>
      <View style={s.row}>
        {GIFTS.map((x) => (
          <Pressable key={x.id} testID={`gift-${x.id}`} onPress={() => setGift(x.id)} style={[s.chip, gift === x.id && s.on]}>
            <Icon name={x.icon as IconName} size={26} color={gift === x.id ? '#000' : colors.primary} /><Text style={[s.small, gift === x.id && { color: '#000' }]}>{x.name}</Text><Text style={[s.small, gift === x.id && { color: '#000' }]}>{x.price}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.row, { alignItems: 'center' }]}>
        <Pressable style={s.step} onPress={() => setQty((q) => Math.max(1, q - 1))}><Icon name="minus" size={16} color="#000" /></Pressable>
        <Text style={s.text}>{qty}</Text>
        <Pressable style={s.step} onPress={() => setQty((q) => Math.min(99, q + 1))}><Icon name="plus" size={16} color="#000" /></Pressable>
        <Text style={s.muted}>Total: {g.price * qty}</Text>
      </View>
      <Pressable disabled={busy} style={s.btn} onPress={() => void send()}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>Send</Text>}</Pressable>
    </Sheet>
  );
}

export function BoostSheet({ post, onClose }: { post: Post; onClose: () => void }) {
  const [coins, setCoins] = useCoins();
  const [hours, setHours] = useState<number>(24);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const r = await boostPost(post.id, hours); setCoins(r.coins); notify('Boost started', `until ${new Date(r.boosted_until).toLocaleString()}`); onClose(); }
    catch (e) { notify('Error', (e as Error).message); }
    setBusy(false);
  };
  return (
    <Sheet title="Boost post" onClose={onClose}>
      <Text style={s.muted}>Balance: {coins ?? '…'} coins · 10 coins/hour</Text>
      <View style={s.row}>
        {BOOST_OPTIONS.map((h) => (
          <Pressable key={h} onPress={() => setHours(h)} style={[s.chip, hours === h && s.on]}><Text style={[s.text, hours === h && { color: '#000' }]}>{h}h · {h * 10}</Text></Pressable>
        ))}
      </View>
      <Pressable disabled={busy} style={s.btn} onPress={() => void go()}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnT}>Boost</Text>}</Pressable>
    </Sheet>
  );
}

const REASONS = ['Spam', 'Harassment', 'Nudity', 'Violence', 'False information'];
export function PostOptions({ post, isMine, onClose, onBoost, onSound }: { post: Post; isMine: boolean; onClose: () => void; onBoost: () => void; onSound: () => void }) {
  const [reporting, setReporting] = useState(false);
  const [other, setOther] = useState('');
  const report = async (reason: string) => {
    if (!reason.trim()) return;
    try { await reportPost(post.id, reason.trim().slice(0, 200)); notify('Report sent'); onClose(); } catch (e) { notify('Error', (e as Error).message); }
  };
  return (
    <Sheet title="Post options" onClose={onClose}>
      {!reporting ? (
        <View style={{ gap: 8 }}>
          <Pressable style={[s.item, s.irow]} onPress={onSound}><Icon name="music" size={18} color={colors.primary} /><Text style={s.text}>Open sound</Text></Pressable>
          {isMine && <Pressable style={[s.item, s.irow]} onPress={onBoost}><Icon name="rocket" size={18} color={colors.primary} /><Text style={s.text}>Boost</Text></Pressable>}
          {!isMine && <Pressable style={[s.item, s.irow]} onPress={() => setReporting(true)}><Icon name="flag" size={18} color="#E53935" /><Text style={[s.text, { color: '#E53935' }]}>Report</Text></Pressable>}
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {REASONS.map((r) => <Pressable key={r} style={s.item} onPress={() => void report(r)}><Text style={s.text}>{r}</Text></Pressable>)}
          <TextInput value={other} onChangeText={setOther} placeholder="Other reason…" placeholderTextColor="#777" style={s.input} maxLength={200} />
          <Pressable style={s.btn} onPress={() => void report(other)}><Text style={s.btnT}>Send</Text></Pressable>
        </View>
      )}
    </Sheet>
  );
}

export function SoundScreen({ sound, onBack, onUser }: { sound: string; onBack: () => void; onUser: (id: string) => void }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { fetchSoundPosts(sound).then(setPosts).catch((e: Error) => setErr(e.message)); }, [sound]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, padding: 14, gap: 10 }}>
      <Pressable accessibilityLabel="Back" onPress={onBack} style={s.irow}><Icon name="back" size={20} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Back</Text></Pressable>
      <View style={s.irow}><Icon name="music" size={20} color={colors.primary} /><Text style={[s.title, { textAlign: 'left' }]}>{sound}</Text></View>
      <Text style={s.muted}>{posts ? `${posts.length} posts` : ''}</Text>
      {!posts && !err && <ActivityIndicator color={colors.primary} />}
      {!!err && <Text style={{ color: '#E53935' }}>{err}</Text>}
      <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} data={posts ?? []} numColumns={3} keyExtractor={(p) => p.id} columnWrapperStyle={{ gap: 4 }} contentContainerStyle={{ gap: 4 }}
        ListEmptyComponent={posts ? <Text style={s.muted}>No published posts use this sound</Text> : null}
        renderItem={({ item }) => (
          <Pressable style={{ width: '32%' }} onPress={() => onUser(item.user_id)}>
            <Image source={{ uri: item.media_urls[0] }} style={{ width: '100%', aspectRatio: 9 / 16, backgroundColor: '#111' }} />
          </Pressable>
        )} />
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#161616', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 12 },
  title: { color: '#fff', fontWeight: '900', fontSize: 16, textAlign: 'center' },
  muted: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  small: { color: '#fff', fontSize: 11, fontWeight: '700' },
  text: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center' },
  on: { backgroundColor: colors.primary },
  step: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  btn: { backgroundColor: colors.primary, borderRadius: 99, padding: 13, alignItems: 'center' },
  btnT: { color: '#000', fontWeight: '900' },
  irow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  item: { padding: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  input: { backgroundColor: '#222', color: '#fff', borderRadius: 12, padding: 12 },
});
