// Shown while the video of a big gift is still loading, so everybody sees at once that it was sent.
// Without `part` it is the plain notice for a phone that cannot play the film at all.
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { giftPicture } from '../../lib/gifts';
import type { GiftPlay } from '../../lib/giftFx';

export function GiftComing({ play, part }: { play: GiftPlay; part?: number }) {
  return (
    <View testID="gift-coming" pointerEvents="none" style={c.root}>
      <View style={c.box}>
        <Image source={{ uri: giftPicture(play.gift.art!) }} style={c.pic} contentFit="contain" />
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={c.text}>{play.from}  →  <Text style={c.name}>{play.gift.name}</Text></Text>
          {part !== undefined && <View style={c.line}><View style={[c.done, { width: `${Math.round(Math.min(1, Math.max(0.04, part)) * 100)}%` }]} /></View>}
        </View>
      </View>
    </View>
  );
}
const c = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 84, alignItems: 'center', zIndex: 9997, elevation: 9997 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '84%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: 'rgba(0,0,0,0.6)' },
  pic: { width: 34, height: 34 },
  text: { color: '#fff', fontSize: 14, fontWeight: '800' }, name: { color: '#FFE7A3' },
  line: { height: 3, minWidth: 130, borderRadius: 2, marginTop: 5, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' }, done: { height: 3, backgroundColor: '#FFD700' },
});
