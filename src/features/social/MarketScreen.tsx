// Marketplace: listings from Supabase; users can list and remove their own items. Checkout not implemented (no payments yet).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { createMarketItem, deleteMarketItem, fetchMarket, MARKET_CATS, myId, type MarketItem } from '../../lib/api';
import { colors } from '../../theme';
import { s } from './GroupsScreen';

const CATS = ['All', ...MARKET_CATS] as const;

export function MarketScreen({ onBack }: { onBack: () => void }) {
  const [cat, setCat] = useState<string>('All');
  const [items, setItems] = useState<MarketItem[] | null>(null);
  const [me, setMe] = useState('');
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [newCat, setNewCat] = useState<string>(MARKET_CATS[0]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setItems(null);
    try { const [i, id] = await Promise.all([fetchMarket(cat), myId()]); setItems(i); setMe(id); setError(''); }
    catch (e) { setError((e as Error).message); setItems([]); }
  }, [cat]);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    const p = Number(price);
    if (!title.trim() || !(p > 0)) { setError('Enter a title and a valid price'); return; }
    setBusy(true);
    try { await createMarketItem(title, newCat, p); setTitle(''); setPrice(''); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={s.pad}>
      <View style={s.head}><Pressable onPress={onBack} hitSlop={10}><Text style={s.h}>←</Text></Pressable><Text style={s.h}>Market</Text><View style={{ width: 20 }} /></View>
      <View style={[s.row, { flexDirection: 'column', alignItems: 'stretch' }]}>
        <TextInput value={title} onChangeText={setTitle} placeholder="Item name" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <TextInput value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="Price (ETB)" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {MARKET_CATS.map((c) => (
            <Pressable key={c} onPress={() => setNewCat(c)} style={newCat === c ? s.btn : s.outline}><Text style={newCat === c ? s.btnT : s.outlineT}>{c}</Text></Pressable>
          ))}
        </View>
        <Pressable style={[s.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={add}><Text style={s.btnT}>List item</Text></Pressable>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {CATS.map((c) => (
          <Pressable key={c} onPress={() => setCat(c)} style={cat === c ? s.btn : s.outline}><Text style={cat === c ? s.btnT : s.outlineT}>{c}</Text></Pressable>
        ))}
      </View>
      {!!error && <Text style={s.err}>{error}</Text>}
      {items === null && <ActivityIndicator color={colors.primary} />}
      {items?.length === 0 && !error && <Text style={s.muted}>No items in this category yet.</Text>}
      {items?.map((i) => (
        <Pressable key={i.id} style={s.row} onPress={() => Alert.alert(i.title, `${i.price_etb.toLocaleString('en-US')} ETB · ${i.seller}\n\nPurchases open once payments are enabled.`)}>
          <View style={{ flex: 1 }}><Text style={s.name}>{i.title}</Text><Text style={s.muted}>{i.category} · {i.seller}</Text></View>
          <Text style={{ color: '#FFA500', fontWeight: '900' }}>{i.price_etb.toLocaleString('en-US')} ETB</Text>
          {i.user_id === me && (
            <Pressable hitSlop={8} onPress={async () => { try { await deleteMarketItem(i.id); await load(); } catch (e) { setError((e as Error).message); } }}>
              <Text style={{ color: '#E53935', fontWeight: '800' }}>✕</Text>
            </Pressable>
          )}
        </Pressable>
      ))}
    </ScrollView>
  );
}
