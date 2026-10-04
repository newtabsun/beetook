// Native stage WITHOUT Skia: loading @shopify/react-native-skia force-closes the Android build
// (vC12 Skia-only test, vC14 feed slideshow). Photos cycle on the shared clock with a fade.
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, View } from 'react-native';

type StageProps = {
  sources: string[]; themeId: number; seconds: number; width: number; playing?: boolean; clock?: { current: number };
};

export function Theme105Stage({ sources, seconds, width, playing = true, clock }: StageProps) {
  const height = (width * 1280) / 720;
  const per = Math.max(0.3, seconds || 2);
  const [idx, setIdx] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const local = useRef(0);
  useEffect(() => {
    if (!playing || sources.length === 0) return;
    const t = setInterval(() => {
      let now: number;
      if (clock) now = clock.current; else { local.current += 0.1; now = local.current; }
      const i = Math.floor(now / per) % sources.length;
      setIdx((prev) => {
        if (prev !== i) { fade.setValue(0.3); Animated.timing(fade, { toValue: 1, duration: 300, useNativeDriver: true }).start(); }
        return i;
      });
    }, 100);
    return () => clearInterval(t);
  }, [playing, sources.length, per, clock, fade]);
  const uri = sources[idx] ?? sources[0];
  return (
    <View style={{ width, height, backgroundColor: '#000', overflow: 'hidden' }}>
      {uri ? <Animated.View style={{ flex: 1, opacity: fade }}><Image source={{ uri }} style={{ width, height }} resizeMode="cover" /></Animated.View> : null}
    </View>
  );
}
