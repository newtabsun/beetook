import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SocialIcon } from '../../components/SocialIcon';
import { colors, radius } from '../../theme';

const SOCIALS = [
  { id: 'telegram', label: 'Telegram', url: 'https://t.me/' },
  { id: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com/' },
  { id: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/' },
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/' },
  { id: 'x', label: 'X', url: 'https://x.com/' },
] as const;

export function ProfileScreen({ onOpenNotes, onOpen }: { onOpenNotes: () => void; onOpen: (id: 'wallet' | 'groups' | 'market' | 'auth') => void }) {
  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <Pressable onPress={onOpenNotes} style={s.item}>
        <Text style={s.itemText}>📝  Your note</Text>
        <Text style={s.chev}>›</Text>
      </Pressable>
      {([['wallet', '🪙  Wallet'], ['groups', '👥  Groups'], ['market', '🛍️  Market'], ['auth', '🔐  Account']] as const).map(([id, l]) => (
        <Pressable key={id} onPress={() => onOpen(id)} style={s.item}>
          <Text style={s.itemText}>{l}</Text>
          <Text style={s.chev}>›</Text>
        </Pressable>
      ))}
      <Text style={s.section}>Follow us</Text>
      <View style={s.grid}>
        {SOCIALS.map((x) => (
          <Pressable key={x.id} style={s.social} onPress={() => void Linking.openURL(x.url)}>
            <SocialIcon id={x.id} label={x.label} />
            <Text style={s.socialText}>{x.label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12 },
  item: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: radius.md, padding: 16, borderWidth: 1, borderColor: colors.border },
  itemText: { color: colors.foreground, fontSize: 15, fontWeight: '600' },
  chev: { color: colors.mutedForeground, fontSize: 18 },
  section: { color: colors.mutedForeground, fontSize: 12, marginTop: 8, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  social: { width: '31%', alignItems: 'center', gap: 6, backgroundColor: colors.card, borderRadius: radius.md, paddingVertical: 12 },
  socialText: { color: colors.foreground, fontSize: 11 },
});
