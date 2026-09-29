// Marketplace backed by Supabase listings and wallet balance. Checkout is not enabled (no payment provider yet).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Icons';
import { createMarketItem, deleteMarketItem, fetchMarket, getWallet, MARKET_CATS, myId, type MarketItem } from '../../lib/api';
import { colors } from '../../theme';

type Tab = 'all' | 'mine';
const A = '#FFA500';

export function MarketScreen({ onBack, embedded }: { onBack?: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState<Tab>('all');
  const [items, setItems] = useState<MarketItem[] | null>(null);
  const [me, setMe] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [selling, setSelling] = useState(false);
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [newCat, setNewCat] = useState<string>(MARKET_CATS[0]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setItems(null);
    try {
      const [i, id, w] = await Promise.all([fetchMarket('All'), myId(), getWallet().catch(() => null)]);
      setItems(i); setMe(id); setBalance(w); setError('');
    } catch (e) { setError((e as Error).message); setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter((i) => (tab === 'all' || i.user_id === me)
      && (!q || i.title.toLowerCase().includes(q) || (i.seller ?? '').toLowerCase().includes(q)));
  }, [items, query, tab, me]);

  const add = async () => {
    const p = Number(price);
    if (!title.trim() || !(p > 0)) { setError('Enter an item name and a valid price'); return; }
    setBusy(true);
    try { await createMarketItem(title, newCat, p); setTitle(''); setPrice(''); setSelling(false); setTab('mine'); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <View style={s.root}>
      <View style={s.head}>
        {(selling || !embedded) && (
          <Pressable accessibilityLabel="Back" style={s.round} onPress={() => (selling ? setSelling(false) : onBack?.())}><Icon name="back" size={20} /></Pressable>
        )}
        <Text style={s.title}>{selling ? 'New item' : 'Marketplace'}</Text>
        {!selling && (
          <Pressable accessibilityLabel="Sell" style={s.sell} onPress={() => setSelling(true)}>
            <Icon name="plus" size={16} color="#000" strokeWidth={2.6} /><Text style={s.sellT}>Sell</Text>
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={s.pad}>
        {selling ? (
          <View style={{ gap: 10 }}>
            <TextInput value={title} onChangeText={setTitle} placeholder="Item name" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
            <TextInput value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="Price (ETB)" placeholderTextColor="rgba(255,255,255,0.4)" style={s.input} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {MARKET_CATS.map((c) => (
                <Pressable key={c} onPress={() => setNewCat(c)} style={[s.chip, newCat === c && s.chipOn]}><Text style={[s.chipT, newCat === c && { color: '#000' }]}>{c}</Text></Pressable>
              ))}
            </View>
            {!!error && <Text style={s.err}>{error}</Text>}
            <Pressable style={[s.cta, busy && { opacity: 0.5 }]} disabled={busy} onPress={add}><Text style={s.ctaT}>List for sale</Text></Pressable>
          </View>
        ) : (
          <>
            <View style={s.search}>
              <Icon name="search" size={16} color="rgba(255,255,255,0.4)" />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search items or sellers" placeholderTextColor="rgba(255,255,255,0.4)" style={s.searchIn} />
              {!!query && <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')}><Icon name="x" size={16} color="rgba(255,255,255,0.5)" /></Pressable>}
            </View>
            <View style={s.bal}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="store" size={12} color={A} /><Text style={s.balL}>Wallet balance</Text></View>
                <Text style={s.balV}>{balance === null ? '—' : `${balance.toLocaleString('en-US')} coins`}</Text>
                <Text style={s.balN}>Checkout opens once payments are enabled</Text>
              </View>
              <Pressable accessibilityLabel="Refresh balance" style={s.balBtn} onPress={() => void getWallet().then(setBalance).catch(() => undefined)}><Icon name="coin" size={16} color="#000" /></Pressable>
            </View>
            <View style={s.seg}>
              {([['all', 'All'], ['mine', 'My listings']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={[s.segI, tab === k && s.segOn]}><Text style={[s.segT, tab === k && { color: '#000' }]}>{l}</Text></Pressable>
              ))}
            </View>
            {!!error && <Text style={s.err}>{error}</Text>}
            {items === null && <ActivityIndicator color={colors.primary} />}
            {items !== null && shown.length === 0 && <Text style={s.empty}>{query ? `No results for "${query}"` : 'No items yet'}</Text>}
            <View style={s.grid}>
              {shown.map((i) => (
                <Pressable key={i.id} style={s.card} onPress={() => Alert.alert(i.title, `${i.price_etb.toLocaleString('en-US')} ETB · ${i.seller}\n\nPurchases open once payments are enabled.`)}>
                  <View style={s.thumb}><Icon name="store" size={34} color="rgba(255,165,0,0.6)" /><Text style={s.cat}>{i.category}</Text></View>
                  <View style={{ padding: 8, gap: 2 }}>
                    <Text numberOfLines={1} style={s.cardT}>{i.title}</Text>
                    <Text style={s.price}>{i.price_etb.toLocaleString('en-US')} ETB</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text numberOfLines={1} style={[s.seller, { flex: 1 }]}>{i.seller}</Text>
                      {i.user_id === me && (
                        <Pressable accessibilityLabel="Delete listing" hitSlop={8} onPress={async () => { try { await deleteMarketItem(i.id); await load(); } catch (e) { setError((e as Error).message); } }}>
                          <Icon name="trash" size={15} color="rgba(255,255,255,0.5)" />
                        </Pressable>
                      )}
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0A0B' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  round: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#fff', fontSize: 18, fontWeight: '900' },
  sell: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: A, borderRadius: 8, paddingHorizontal: 12, height: 32 },
  sellT: { color: '#000', fontWeight: '800', fontSize: 12 },
  pad: { padding: 16, gap: 12, paddingBottom: 40 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, borderRadius: 99, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  searchIn: { flex: 1, color: '#fff', fontSize: 14 },
  bal: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 12, paddingVertical: 8 },
  balL: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600' },
  balV: { color: '#fff', fontSize: 14, fontWeight: '900' },
  balN: { color: 'rgba(255,255,255,0.4)', fontSize: 10 },
  balBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: A, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', gap: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.05)', padding: 4 },
  segI: { flex: 1, borderRadius: 99, paddingVertical: 6, alignItems: 'center' },
  segOn: { backgroundColor: A },
  segT: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: { width: '48.5%', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)' },
  thumb: { aspectRatio: 1, backgroundColor: '#17171a', alignItems: 'center', justifyContent: 'center' },
  cat: { position: 'absolute', left: 8, top: 8, color: '#fff', fontSize: 10, fontWeight: '800', backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  cardT: { color: '#fff', fontSize: 14, fontWeight: '800' },
  price: { color: A, fontSize: 12, fontWeight: '800' },
  seller: { color: 'rgba(255,255,255,0.55)', fontSize: 10 },
  empty: { color: 'rgba(255,255,255,0.4)', textAlign: 'center', paddingVertical: 40 },
  err: { color: '#E53935' },
  input: { backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', color: '#fff', borderRadius: 12, padding: 12 },
  chip: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: A, borderColor: A },
  chipT: { color: '#fff', fontSize: 12, fontWeight: '700' },
  cta: { backgroundColor: A, borderRadius: 12, padding: 13, alignItems: 'center' },
  ctaT: { color: '#000', fontWeight: '900' },
});
