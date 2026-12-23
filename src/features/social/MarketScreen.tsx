import { requireSignIn } from '../../lib/guest';
import { friendlyError } from '../../lib/errors';
// Marketplace listings. Buyers and sellers contact each other by Inbox or phone and agree on payment themselves.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from '../../components/CachedImage';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useActiveInterval } from '../../lib/appActive';

/** Listings arrive through Realtime; this slow poll only repairs a dropped subscription. */
const MARKET_FALLBACK_MS = 120_000;
import { Icon } from '../../components/Icons';
import {
  createMarketItem, deleteMarketItem, fetchMarket, marketInquiry, marketPhone, myIdOrNull, setMarketStatus, subscribeTables, type MarketItem,
} from '../../lib/api';
import { sendSupport } from '../../lib/menu';
import { showConfirm, showToast } from '../../components/DialogHost';
import { T } from '../../lib/supabase';
import { openInbox } from '../../lib/inboxNav';
import { RichTextInput, RichTextView, richToPlain } from '../../components/RichText';
import { colors } from '../../theme';

type Tab = 'browse' | 'listings';
const REPORT_REASONS = ['Scam or fraud', 'Prohibited or illegal item', 'Wrong or misleading information', 'Offensive content'] as const;
const A = '#FFA500';
const birr = (etb: number) => `${etb.toLocaleString('en-US')} ETB`;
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
  const ref = useRef<ScrollView>(null);
  const hold = useRef(0);
  useEffect(() => {
    if (photos.length < 2) return;
    const t = setInterval(() => {
      if (Date.now() < hold.current) return;
      setI((c) => { const n = (c + 1) % photos.length; ref.current?.scrollTo({ x: n * w, animated: true }); return n; });
    }, 3500);
    return () => clearInterval(t);
  }, [photos.length, w]);
  if (!photos.length) return <View style={{ width: w, height: w, backgroundColor: 'rgba(255,255,255,0.05)' }} />;
  return (
    <View>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => { hold.current = Date.now() + 6000; }}
        onMomentumScrollEnd={(e) => { hold.current = Date.now() + 6000; setI(Math.round(e.nativeEvent.contentOffset.x / w)); }}
        onScroll={(e) => { const n = Math.round(e.nativeEvent.contentOffset.x / w); if (n !== i) setI(n); }} scrollEventThrottle={64}>
        {photos.map((p) => <Image key={p} source={{ uri: p }} style={{ width: w, height: w }} resizeMode="cover" />)}
      </ScrollView>
      {photos.length > 1 && (
        <View style={s.dots}>{photos.map((p, k) => <View key={p} style={[s.dot, k === i && s.dotOn]} />)}</View>
      )}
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
    if (!richToPlain(title).trim() || !photos.length || !(Number(etb) > 0)) return setErr('Title, at least 1 photo and price are required');
    if (!validPhone(phone)) return setErr('Enter a valid phone number (+2519XXXXXXXX)');
    if (!address.trim()) return setErr('Enter an address');
    setBusy(true); setErr('');
    try {
      await createMarketItem({ title, description: desc, photos, priceEtb: Number(etb), phone: normPhone(phone), address: address.trim(), delivery, autoReplyOn: autoOn, autoReply: autoText.trim() });
      onDone();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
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
      <RichTextInput label="Product name" value={title} onChange={setTitle} placeholder="Product name" />
      <RichTextInput label="Description" multiline value={desc} onChange={setDesc} placeholder="Description (condition, size…)" />
      <View>
        <Text style={s.lbl}>Price (ETB)</Text>
        <TextInput value={etb} onChangeText={(v) => setEtb(v.replace(/[^0-9]/g, '').slice(0, 7))} keyboardType="number-pad" placeholder="0" placeholderTextColor={PH} style={[s.input, { marginTop: 4 }]} accessibilityLabel="Price in ETB" />
      </View>
      <View style={s.iconIn}><Icon name="phone" size={16} color={PH} /><TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+251 9XX XXX XXX" placeholderTextColor={PH} style={s.iconInT} /></View>
      <View style={s.iconIn}><Icon name="mapPin" size={16} color={PH} /><TextInput value={address} onChangeText={setAddress} placeholder="Address (city, area)" placeholderTextColor={PH} style={s.iconInT} /></View>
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

function Detail({ l, mine, onChanged }: { l: MarketItem; mine: boolean; onChanged: () => void }) {
  const [phone, setPhone] = useState('');
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const name = l.seller ?? 'seller';
  const item = richToPlain(l.title).trim();
  const sold = l.status === 'sold';
  const inquiry = `Hello ${name}, I am interested in '${item}' for ${birr(l.price_etb)}. Is it still available?\nሰላም ${name}፣ '${item}' በ ${l.price_etb.toLocaleString('en-US')} ብር የመግዛት ፍላጎት አለኝ። አሁንም አለ?`;
  useEffect(() => { marketPhone(l.id).then(setPhone).catch(() => undefined); }, [l.id]);
  const toggleSold = async () => {
    setBusy(true); setErr('');
    try { await setMarketStatus(l.id, sold ? 'active' : 'sold'); onChanged(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const report = async (reason: string) => {
    setBusy(true); setErr('');
    try { await sendSupport(`Marketplace report: ${reason}\nProduct: ${item.slice(0, 200)}\nProduct ID: ${l.id}\nSeller ID: ${l.user_id}`); setReporting(false); showToast('Report sent', 'Thank you. Our team will review this product.'); }
    catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <View>
      <PhotoSlider photos={l.photos} />
      <View style={{ padding: 16, gap: 12 }}>
        <Text style={s.bigPrice}>{birr(l.price_etb)}{sold ? ' · Sold' : ''}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <DeliveryBadge on={l.delivery} />
          {!!l.address && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="mapPin" size={14} color={A} /><Text style={s.addr}>{l.address}</Text></View>}
        </View>
        <RichTextView html={l.title} style={[s.bigPrice, { fontSize: 18 }]} />
        {!!richToPlain(l.description ?? '') && <RichTextView html={l.description} style={s.desc} />}
        <Text style={s.sub}>Seller: {l.seller} · Listed {new Date(l.created_at).toLocaleDateString()}</Text>
        {!mine && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {!!phone && (
              <Pressable accessibilityLabel="Call seller" style={[s.call, { flex: 1 }]} onPress={() => void Linking.openURL(`tel:${phone}`)}>
                <Icon name="phone" size={16} color={A} /><Text style={s.callT}>Call</Text>
              </Pressable>
            )}
            <Pressable accessibilityLabel="Message seller in Inbox" style={[s.call, { flex: 1, backgroundColor: A, borderColor: A }]} onPress={() => { if (requireSignIn()) { void marketInquiry(l.id); openInbox({ id: l.user_id, username: null, display_name: l.seller ?? null }, inquiry); } }}>
              <Icon name="send" size={16} color="#000" /><Text style={[s.callT, { color: '#000' }]}>Message seller</Text>
            </Pressable>
          </View>
        )}
        {mine && (
          <Pressable disabled={busy} style={[s.cta, busy && { opacity: 0.5 }]} onPress={() => void toggleSold()}><Text style={s.ctaT}>{sold ? 'Put back on sale' : 'Mark as sold'}</Text></Pressable>
        )}
        {!mine && (
          <View style={s.safety}>
            <Icon name="shield" size={16} color="#A7F3D0" />
            <Text style={s.safetyT}>Bee Took does not handle payment or delivery. Meet in a public place, check the product first, and do not send money in advance.</Text>
          </View>
        )}
        {!mine && (reporting ? (
          <View style={s.sheet}>
            <Text style={s.cardT}>Why are you reporting this product?</Text>
            {REPORT_REASONS.map((r) => <Pressable key={r} disabled={busy} style={s.reason} onPress={() => void report(r)}><Text style={s.desc}>{r}</Text></Pressable>)}
            <Pressable onPress={() => setReporting(false)}><Text style={[s.sub, { textAlign: 'center', paddingVertical: 6 }]}>Cancel</Text></Pressable>
          </View>
        ) : (
          <Pressable accessibilityLabel="Report product" onPress={() => { if (requireSignIn()) setReporting(true); }}><Text style={[s.sub, { textAlign: 'center', paddingVertical: 6, textDecorationLine: 'underline' }]}>Report this product</Text></Pressable>
        ))}
        {!!err && <Text style={s.err}>{err}</Text>}
      </View>
    </View>
  );
}

export function MarketScreen({ onBack, embedded }: { onBack?: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState<Tab>('browse');
  const [items, setItems] = useState<MarketItem[] | null>(null);
  const [me, setMe] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [i, id] = await Promise.all([fetchMarket('All'), myIdOrNull()]);
      setItems(i); setMe(id); setError('');
    } catch (e) { setError(friendlyError(e)); setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => subscribeTables('market', [{ table: T.market }], () => void load()), [load]);
  useActiveInterval(() => void load(), MARKET_FALLBACK_MS);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (items ?? []).filter((l) => l.status !== 'sold' && (!q || richToPlain(l.title).toLowerCase().includes(q) || richToPlain(l.description ?? '').toLowerCase().includes(q) || (l.seller ?? '').toLowerCase().includes(q) || (l.address ?? '').toLowerCase().includes(q))), [items, q]);
  const mine = useMemo(() => (items ?? []).filter((l) => l.user_id === me), [items, me]);
  const listing = items?.find((l) => l.id === open);

  const remove = async (id: string) => {
    if (!(await showConfirm({ title: 'Delete this product?', message: 'It will be removed from the Marketplace.', ok: 'Delete', cancel: 'Keep', destructive: true }))) return;
    try { await deleteMarketItem(id); await load(); } catch (e) { setError(friendlyError(e)); }
  };

  return (
    <View style={s.root}>
      <View style={s.head}>
        {(creating || listing || !embedded) && (
          <Pressable accessibilityLabel="Back" style={s.round} onPress={() => (creating ? setCreating(false) : listing ? setOpen(null) : onBack?.())}><Icon name="back" size={20} /></Pressable>
        )}
        <Text numberOfLines={1} style={s.title}>{creating ? 'New product' : listing ? richToPlain(listing.title) : 'Marketplace'}</Text>
        {!creating && !listing && (
          <Pressable accessibilityLabel="Sell" style={s.sell} onPress={() => { if (requireSignIn()) setCreating(true); }}>
            <Icon name="plus" size={16} color="#000" strokeWidth={2.6} /><Text style={s.sellT}>Sell</Text>
          </Pressable>
        )}
      </View>
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} stickyHeaderIndices={creating || listing ? undefined : [0]}
        contentContainerStyle={{ paddingBottom: embedded ? 110 : 40 }} keyboardShouldPersistTaps="handled">
        {creating ? (
          <View style={{ padding: 16 }}><NewListing onDone={() => { setCreating(false); setTab('listings'); void load(); }} /></View>
        ) : listing ? (
          <Detail l={listing} mine={listing.user_id === me} onChanged={() => void load()} />
        ) : [
          <View key="search" style={s.stick}>
            <View style={s.search}>
              <Icon name="search" size={16} color={PH} />
              <TextInput value={query} onChangeText={(v) => { setQuery(v); setTab('browse'); }} placeholder="Search products, sellers or location" placeholderTextColor={PH} style={s.searchIn} />
              {!!query && <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')}><Icon name="x" size={16} color="rgba(255,255,255,0.5)" /></Pressable>}
            </View>
          </View>,
          <View key="body" style={{ paddingHorizontal: 16, gap: 12 }}>
            <View style={s.seg}>
              {([['browse', 'All'], ['listings', 'My products']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => { if (k !== 'browse' && !requireSignIn('tab')) return; setTab(k); }} style={[s.segI, tab === k && s.segOn]}><Text style={[s.segT, tab === k && { color: '#000' }]}>{l}</Text></Pressable>
              ))}
            </View>
            {!!error && <Text style={s.err}>{error}</Text>}
            {items === null && <ActivityIndicator color={colors.primary} />}
            {items !== null && tab === 'browse' && (
              <View style={s.grid}>
                {filtered.length === 0 && <Text style={s.empty}>{q ? `No results for "${query}"` : 'No products yet'}</Text>}
                {filtered.map((l) => (
                  <Pressable key={l.id} style={s.card} onPress={() => { if (requireSignIn()) setOpen(l.id); }} accessibilityLabel={`Open ${richToPlain(l.title)}`}>
                    <View style={s.thumb}>
                      {l.photos[0] ? <Image source={{ uri: l.photos[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Icon name="store" size={34} color="rgba(255,165,0,0.6)" />}
                    </View>
                    <View style={{ padding: 8, gap: 2 }}>
                      <RichTextView html={l.title} style={s.cardT} numberOfLines={1} />
                      <Text style={s.price}>{birr(l.price_etb)}</Text>
                      {!!l.address && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name="mapPin" size={11} color="rgba(255,255,255,0.55)" /><Text numberOfLines={1} style={s.seller}>{l.address}</Text></View>}
                      <View style={{ marginTop: 4, flexDirection: 'row' }}><DeliveryBadge on={l.delivery} /></View>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
            {items !== null && tab === 'listings' && (mine.length === 0 ? <Text style={s.empty}>Nothing yet</Text> : mine.map((l) => (
              <View key={l.id} style={s.mineRow}>
                {l.photos[0] ? <Image source={{ uri: l.photos[0] }} style={s.mineImg} /> : <View style={s.mineImg} />}
                <Pressable style={{ flex: 1 }} onPress={() => setOpen(l.id)}>
                  <RichTextView html={l.title} style={s.cardT} numberOfLines={1} />
                  <Text style={s.seller}>{birr(l.price_etb)} · {l.status === 'sold' ? 'Sold' : 'On sale'}</Text>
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
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, borderRadius: 99, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.08)' },
  searchIn: { flex: 1, color: '#fff', fontSize: 14 },
  seg: { flexDirection: 'row', gap: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.05)', padding: 4 },
  segI: { flex: 1, borderRadius: 99, paddingVertical: 6, alignItems: 'center' },
  segOn: { backgroundColor: A },
  segT: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: { width: '48.3%', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)' },
  thumb: { aspectRatio: 1, backgroundColor: '#17171a', alignItems: 'center', justifyContent: 'center' },
  cardT: { color: '#fff', fontSize: 14, fontWeight: '800' },
  price: { color: A, fontSize: 12, fontWeight: '800' },
  seller: { color: 'rgba(255,255,255,0.55)', fontSize: 10, flexShrink: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  badgeT: { fontSize: 10, fontWeight: '800' },
  empty: { width: '100%', color: 'rgba(255,255,255,0.4)', textAlign: 'center', paddingVertical: 40, fontSize: 14 },
  err: { color: '#E53935' },
  hint: { color: 'rgba(255,255,255,0.4)', fontSize: 10, marginTop: 4 },
  lbl: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600' },
  input: { backgroundColor: 'rgba(255,255,255,0.08)', color: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  iconIn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 8, paddingHorizontal: 12, height: 42 },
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
  safety: { flexDirection: 'row', gap: 8, borderRadius: 12, backgroundColor: 'rgba(16,185,129,0.1)', padding: 12 },
  safetyT: { flex: 1, color: '#A7F3D0', fontSize: 11 },
  mineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 12 },
  mineImg: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#17171a' },
  reason: { borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 12, paddingVertical: 10 },
  sheet: { gap: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', padding: 12 },
});
