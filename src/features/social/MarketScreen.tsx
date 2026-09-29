// Marketplace mirroring the web reference; all data comes from Supabase. Checkout is not enabled (no payment provider yet).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Icon } from '../../components/Icons';
import { createMarketItem, deleteMarketItem, fetchMarket, getWallet, myId, type MarketItem } from '../../lib/api';
import { colors } from '../../theme';

type Tab = 'browse' | 'purchases' | 'listings';
const A = '#FFA500';
const COINS_PER_ETB = 10;
const COINS_PER_USDT = 1600;
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? String(+n.toFixed(d)) : '');
const coins = (etb: number) => (etb * COINS_PER_ETB).toLocaleString('en-US');
const validPhone = (p: string) => /^\+2519\d{8}$/.test(p.replace(/[\s-]/g, '').replace(/^09/, '+2519'));
const normPhone = (p: string) => p.replace(/[\s-]/g, '').replace(/^09/, '+2519');
const PH = 'rgba(255,255,255,0.4)';

function DeliveryBadge({ on }: { on: boolean }) {
  return on ? (
    <View style={[s.badge, { backgroundColor: 'rgba(16,185,129,0.15)' }]}><Icon name="car" size={11} color="#6EE7B7" /><Text style={[s.badgeT, { color: '#6EE7B7' }]}>Delivery</Text></View>
  ) : (
    <View style={[s.badge, { backgroundColor: 'rgba(255,255,255,0.1)' }]}><Text style={[s.badgeT, { color: 'rgba(255,255,255,0.5)' }]}>No delivery</Text></View>
  );
}

function PhotoSlider({ photos }: { photos: string[] }) {
  const { width } = useWindowDimensions();
  const w = Math.min(width, 430);
  const [i, setI] = useState(0);
  if (!photos.length) return <View style={{ width: w, height: w, backgroundColor: 'rgba(255,255,255,0.05)' }} />;
  return (
    <View>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / w))}>
        {photos.map((p) => <Image key={p} source={{ uri: p }} style={{ width: w, height: w }} resizeMode="cover" />)}
      </ScrollView>
      {photos.length > 1 && (
        <View style={s.dots}>{photos.map((p, k) => <View key={p} style={[s.dot, k === i && s.dotOn]} />)}</View>
      )}
    </View>
  );
}

function PriceTriple({ etb, setEtb }: { etb: string; setEtb: (v: string) => void }) {
  const [focus, setFocus] = useState<'c' | 'e' | 'u' | null>(null);
  const [raw, setRaw] = useState('');
  const e = Number(etb);
  const val = (k: 'c' | 'e' | 'u') => (focus === k ? raw : !etb ? '' : k === 'e' ? etb : k === 'c' ? String(Math.round(e * COINS_PER_ETB)) : fmt((e * COINS_PER_ETB) / COINS_PER_USDT, 4));
  const change = (k: 'c' | 'e' | 'u', v: string) => {
    setRaw(v);
    if (!v) return setEtb('');
    const n = Number(v);
    setEtb(fmt(k === 'e' ? n : k === 'c' ? n / COINS_PER_ETB : (n * COINS_PER_USDT) / COINS_PER_ETB));
  };
  const field = (k: 'c' | 'e' | 'u', label: string) => (
    <View style={{ flex: 1 }}>
      <Text style={s.lbl}>{label}</Text>
      <TextInput value={val(k)} keyboardType="numeric" onFocus={() => { setFocus(k); setRaw(val(k)); }} onBlur={() => setFocus(null)}
        onChangeText={(v) => change(k, v)} style={[s.input, { height: 40, paddingVertical: 0, marginTop: 4 }]} accessibilityLabel={`Price in ${label}`} />
    </View>
  );
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 8 }}>{field('c', 'Coin')}{field('e', 'ETB')}{field('u', 'USDT')}</View>
      <Text style={s.hint}>1 ETB = {COINS_PER_ETB} coins · 1 USDT = {COINS_PER_USDT.toLocaleString('en-US')} coins</Text>
    </View>
  );
}

function NewListing({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [etb, setEtb] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [delivery, setDelivery] = useState(false);
  const [autoOn, setAutoOn] = useState(true);
  const [autoText, setAutoText] = useState('Hello {name}! Thanks for your interest. I will confirm and reply shortly, or call me now.');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 3 - photos.length, quality: 0.8 });
    if (!r.canceled) setPhotos((p) => [...p, ...r.assets.map((a) => a.uri)].slice(0, 3));
  };
  const submit = async () => {
    if (!title.trim() || !photos.length || !(Number(etb) > 0)) return setErr('Title, at least 1 photo and price are required');
    if (!validPhone(phone)) return setErr('Enter a valid phone number (+2519XXXXXXXX)');
    if (!address.trim()) return setErr('Enter an address');
    setBusy(true); setErr('');
    try {
      await createMarketItem({ title, description: desc.trim(), photos, priceEtb: Number(etb), phone: normPhone(phone), address: address.trim(), delivery, autoReplyOn: autoOn, autoReply: autoText.trim() });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.pGrid}>
        {photos.map((p, k) => (
          <View key={p} style={s.pCell}>
            <Image source={{ uri: p }} style={StyleSheet.absoluteFill} />
            <Pressable accessibilityLabel="Remove photo" style={s.pX} onPress={() => setPhotos(photos.filter((_, j) => j !== k))}><Icon name="x" size={12} /></Pressable>
          </View>
        ))}
        {photos.length < 3 && (
          <Pressable accessibilityLabel="Add photos" style={[s.pCell, s.pAdd]} onPress={pick}>
            <Icon name="image" size={24} color="rgba(255,255,255,0.6)" /><Text style={s.pAddT}>{photos.length}/3 photos</Text>
          </Pressable>
        )}
      </View>
      <TextInput value={title} onChangeText={setTitle} placeholder="Item name" placeholderTextColor={PH} style={s.input} />
      <TextInput value={desc} onChangeText={setDesc} multiline placeholder="Description (condition, size…)" placeholderTextColor={PH} style={[s.input, { minHeight: 80, textAlignVertical: 'top' }]} />
      <PriceTriple etb={etb} setEtb={setEtb} />
      <View style={s.iconIn}><Icon name="phone" size={16} color={PH} /><TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+251 9XX XXX XXX" placeholderTextColor={PH} style={s.iconInT} /></View>
      <View style={s.iconIn}><Icon name="globe" size={16} color={PH} /><TextInput value={address} onChangeText={setAddress} placeholder="Address (city, area)" placeholderTextColor={PH} style={s.iconInT} /></View>
      <View style={s.rowBox}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="car" size={16} color={A} /><Text style={s.rowT}>Delivery</Text></View>
        <View style={s.yn}>
          {([true, false] as const).map((v) => (
            <Pressable key={String(v)} onPress={() => setDelivery(v)} style={[s.ynI, delivery === v && { backgroundColor: A }]}><Text style={[s.ynT, delivery === v && { color: '#000' }]}>{v ? 'Yes' : 'No'}</Text></Pressable>
          ))}
        </View>
      </View>
      <View style={[s.rowBox, { flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={s.rowT}>Auto-reply to inquiries</Text>
          <Pressable accessibilityLabel="Toggle auto-reply" onPress={() => setAutoOn(!autoOn)} style={[s.tog, { backgroundColor: autoOn ? A : 'rgba(255,255,255,0.2)' }]}>
            <View style={[s.togK, autoOn && { transform: [{ translateX: 20 }] }]} />
          </Pressable>
        </View>
        {autoOn && (
          <>
            <TextInput value={autoText} onChangeText={setAutoText} multiline placeholder="Your auto-reply message" placeholderTextColor={PH} style={[s.input, { minHeight: 90, backgroundColor: 'rgba(0,0,0,0.4)', textAlignVertical: 'top' }]} />
            <Text style={s.hint}>Line breaks are kept · use {'{name}'} for the buyer's name</Text>
          </>
        )}
      </View>
      {!!err && <Text style={s.err}>{err}</Text>}
      <Pressable style={[s.cta, busy && { opacity: 0.5 }]} disabled={busy} onPress={submit}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.ctaT}>List for sale</Text>}</Pressable>
    </View>
  );
}

function Detail({ l, mine }: { l: MarketItem; mine: boolean }) {
  return (
    <View>
      <PhotoSlider photos={l.photos} />
      <View style={{ padding: 16, gap: 12 }}>
        <Text style={s.bigPrice}>{coins(l.price_etb)} coins</Text>
        <Text style={s.sub}>≈ {fmt(l.price_etb)} ETB · {fmt((l.price_etb * COINS_PER_ETB) / COINS_PER_USDT, 4)} USDT</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <DeliveryBadge on={l.delivery} />
          {!!l.address && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="globe" size={14} color={A} /><Text style={s.addr}>{l.address}</Text></View>}
        </View>
        {!!l.description && <Text style={s.desc}>{l.description}</Text>}
        {!mine && !!l.phone && (
          <Pressable accessibilityLabel="Call seller" style={s.call} onPress={() => void Linking.openURL(`tel:${l.phone}`)}>
            <Icon name="phone" size={16} color={A} /><Text style={s.callT}>Call</Text>
          </Pressable>
        )}
        <Text style={s.sub}>Seller: {l.seller}</Text>
        <View style={s.escrow}>
          <Icon name="shield" size={16} color="#A7F3D0" />
          <Text style={s.escrowT}>Escrow: only the price is held. Funds go to the seller only when you tap "Received". If the seller does not respond in 48 h the request is cancelled; after shipping it auto-confirms in 7 days.</Text>
        </View>
        {!mine && (
          <>
            <Pressable style={[s.cta, { opacity: 0.45 }]} disabled accessibilityState={{ disabled: true }}><Text style={s.ctaT}>{l.status === 'active' ? 'Buy' : l.status === 'reserved' ? 'Reserved' : 'Sold'}</Text></Pressable>
            <Text style={[s.hint, { textAlign: 'center' }]}>Checkout opens once payments are enabled</Text>
          </>
        )}
      </View>
    </View>
  );
}

export function MarketScreen({ onBack, embedded }: { onBack?: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState<Tab>('browse');
  const [items, setItems] = useState<MarketItem[] | null>(null);
  const [me, setMe] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [i, id, w] = await Promise.all([fetchMarket('All'), myId(), getWallet().catch(() => null)]);
      setItems(i); setMe(id); setBalance(w); setError('');
    } catch (e) { setError((e as Error).message); setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (items ?? []).filter((l) => l.status !== 'sold' && (!q || l.title.toLowerCase().includes(q) || (l.seller ?? '').toLowerCase().includes(q))), [items, q]);
  const mine = useMemo(() => (items ?? []).filter((l) => l.user_id === me), [items, me]);
  const listing = items?.find((l) => l.id === open);

  const remove = async (id: string) => {
    try { await deleteMarketItem(id); await load(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <View style={s.root}>
      <View style={s.head}>
        {(creating || listing || !embedded) && (
          <Pressable accessibilityLabel="Back" style={s.round} onPress={() => (creating ? setCreating(false) : listing ? setOpen(null) : onBack?.())}><Icon name="back" size={20} /></Pressable>
        )}
        <Text numberOfLines={1} style={s.title}>{creating ? 'New item' : listing ? listing.title : 'Marketplace'}</Text>
        {!creating && !listing && (
          <Pressable accessibilityLabel="Sell" style={s.sell} onPress={() => setCreating(true)}>
            <Icon name="plus" size={16} color="#000" strokeWidth={2.6} /><Text style={s.sellT}>Sell</Text>
          </Pressable>
        )}
      </View>
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} stickyHeaderIndices={creating || listing ? undefined : [0]}
        contentContainerStyle={{ paddingBottom: embedded ? 110 : 40 }} keyboardShouldPersistTaps="handled">
        {creating ? (
          <View style={{ padding: 16 }}><NewListing onDone={() => { setCreating(false); setTab('listings'); void load(); }} /></View>
        ) : listing ? (
          <Detail l={listing} mine={listing.user_id === me} />
        ) : [
          <View key="search" style={s.stick}>
            <View style={s.search}>
              <Icon name="search" size={16} color={PH} />
              <TextInput value={query} onChangeText={(v) => { setQuery(v); setTab('browse'); }} placeholder="Search items or sellers" placeholderTextColor={PH} style={s.searchIn} />
              {!!query && <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')}><Icon name="x" size={16} color="rgba(255,255,255,0.5)" /></Pressable>}
            </View>
          </View>,
          <View key="body" style={{ paddingHorizontal: 16, gap: 12 }}>
            <View style={s.bal}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="store" size={12} color={A} /><Text style={s.balL}>Market balance</Text></View>
                <Text style={s.balV}>{balance === null ? '—' : `${balance.toLocaleString('en-US')} coins`}</Text>
              </View>
              <Pressable accessibilityLabel="Refresh balance" style={s.balBtn} onPress={() => void getWallet().then(setBalance).catch(() => undefined)}><Icon name="coin" size={16} color="#000" /></Pressable>
            </View>
            <Text style={[s.hint, { marginTop: -8 }]}>For marketplace purchases only</Text>
            <View style={s.seg}>
              {([['browse', 'All'], ['purchases', 'My purchases'], ['listings', 'My listings']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={[s.segI, tab === k && s.segOn]}><Text style={[s.segT, tab === k && { color: '#000' }]}>{l}</Text></Pressable>
              ))}
            </View>
            {!!error && <Text style={s.err}>{error}</Text>}
            {items === null && <ActivityIndicator color={colors.primary} />}
            {items !== null && tab === 'browse' && (
              <View style={s.grid}>
                {filtered.length === 0 && <Text style={s.empty}>{q ? `No results for "${query}"` : 'No items yet'}</Text>}
                {filtered.map((l) => (
                  <Pressable key={l.id} style={s.card} onPress={() => setOpen(l.id)} accessibilityLabel={`Open ${l.title}`}>
                    <View style={s.thumb}>
                      {l.photos[0] ? <Image source={{ uri: l.photos[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Icon name="store" size={34} color="rgba(255,165,0,0.6)" />}
                      {l.status === 'reserved' && <Text style={s.resv}>Reserved</Text>}
                    </View>
                    <View style={{ padding: 8, gap: 2 }}>
                      <Text numberOfLines={1} style={s.cardT}>{l.title}</Text>
                      <Text style={s.price}>{coins(l.price_etb)} coins</Text>
                      {!!l.address && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="globe" size={11} color="rgba(255,255,255,0.55)" /><Text numberOfLines={1} style={s.seller}>{l.address}</Text></View>}
                      <View style={{ marginTop: 4, flexDirection: 'row' }}><DeliveryBadge on={l.delivery} /></View>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
            {items !== null && tab === 'purchases' && <Text style={s.empty}>Nothing yet</Text>}
            {items !== null && tab === 'listings' && (mine.length === 0 ? <Text style={s.empty}>Nothing yet</Text> : mine.map((l) => (
              <View key={l.id} style={s.mineRow}>
                {l.photos[0] ? <Image source={{ uri: l.photos[0] }} style={s.mineImg} /> : <View style={s.mineImg} />}
                <Pressable style={{ flex: 1 }} onPress={() => setOpen(l.id)}>
                  <Text numberOfLines={1} style={s.cardT}>{l.title}</Text>
                  <Text style={s.seller}>{coins(l.price_etb)} coins · {l.status}</Text>
                </Pressable>
                <Pressable accessibilityLabel="Delete listing" hitSlop={8} onPress={() => void remove(l.id)}><Icon name="trash" size={16} color="rgba(255,255,255,0.5)" /></Pressable>
              </View>
            )))}
          </View>,
        ]}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0A0B' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  round: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#fff', fontSize: 18, fontWeight: '900' },
  sell: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: A, borderRadius: 6, paddingHorizontal: 12, height: 32 },
  sellT: { color: '#000', fontWeight: '800', fontSize: 12 },
  stick: { backgroundColor: '#0A0A0B', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, borderRadius: 99, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  searchIn: { flex: 1, color: '#fff', fontSize: 14 },
  bal: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 12, paddingVertical: 8, marginTop: 4 },
  balL: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600' },
  balV: { color: '#fff', fontSize: 14, fontWeight: '900' },
  balBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: A, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', gap: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.05)', padding: 4 },
  segI: { flex: 1, borderRadius: 99, paddingVertical: 6, alignItems: 'center' },
  segOn: { backgroundColor: A },
  segT: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: { width: '48.3%', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)' },
  thumb: { aspectRatio: 1, backgroundColor: '#17171a', alignItems: 'center', justifyContent: 'center' },
  resv: { position: 'absolute', left: 8, top: 8, color: '#fff', fontSize: 10, fontWeight: '800', backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  cardT: { color: '#fff', fontSize: 14, fontWeight: '800' },
  price: { color: A, fontSize: 12, fontWeight: '800' },
  seller: { color: 'rgba(255,255,255,0.55)', fontSize: 10, flexShrink: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  badgeT: { fontSize: 10, fontWeight: '800' },
  empty: { width: '100%', color: 'rgba(255,255,255,0.4)', textAlign: 'center', paddingVertical: 40, fontSize: 14 },
  err: { color: '#E53935' },
  hint: { color: 'rgba(255,255,255,0.4)', fontSize: 10, marginTop: 4 },
  lbl: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600' },
  input: { backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', color: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  iconIn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 8, paddingHorizontal: 12, height: 42 },
  iconInT: { flex: 1, color: '#fff', fontSize: 14 },
  rowBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', paddingHorizontal: 12, paddingVertical: 8 },
  rowT: { color: '#fff', fontSize: 14, fontWeight: '700' },
  yn: { flexDirection: 'row', gap: 4, borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.4)', padding: 4 },
  ynI: { minWidth: 52, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center' },
  ynT: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800' },
  tog: { width: 44, height: 24, borderRadius: 12, padding: 2 },
  togK: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  pGrid: { flexDirection: 'row', gap: 8 },
  pCell: { width: '31.5%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden' },
  pAdd: { borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', gap: 2 },
  pAddT: { color: 'rgba(255,255,255,0.6)', fontSize: 10 },
  pX: { position: 'absolute', right: 4, top: 4, borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.6)', padding: 4 },
  cta: { backgroundColor: A, borderRadius: 8, height: 44, alignItems: 'center', justifyContent: 'center' },
  ctaT: { color: '#000', fontWeight: '900' },
  dots: { position: 'absolute', bottom: 8, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' },
  dotOn: { width: 16, backgroundColor: A },
  bigPrice: { color: '#fff', fontSize: 24, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  addr: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  desc: { color: 'rgba(255,255,255,0.8)', fontSize: 14 },
  call: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.1)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  callT: { color: '#fff', fontWeight: '800', fontSize: 14 },
  escrow: { flexDirection: 'row', gap: 8, borderRadius: 12, backgroundColor: 'rgba(16,185,129,0.1)', padding: 12 },
  escrowT: { flex: 1, color: '#A7F3D0', fontSize: 11 },
  mineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 12 },
  mineImg: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#17171a' },
});
