// Renders a user post's media with its edit applied (photo slideshow via 105 themes, or trimmed video).
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { View } from 'react-native';
import { DEFAULT_THEME_ID, type MediaEdit } from './edit';
import { Theme105Stage } from './themes105/Theme105Stage';

export function EditedVideo({ uri, edit, width, height }: { uri: string; edit?: MediaEdit; width: number; height: number }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.play(); });
  useEffect(() => {
    player.playbackRate = edit?.speed ?? 1;
    player.muted = !!edit?.muted;
    const start = edit?.trimStart ?? 0;
    const t = setInterval(() => {
      const end = edit?.trimEnd;
      if (player.currentTime < start || (end && player.currentTime >= end)) player.currentTime = start;
    }, 150);
    return () => clearInterval(t);
  }, [player, edit?.speed, edit?.muted, edit?.trimStart, edit?.trimEnd]);
  return <VideoView player={player} style={{ width, height, backgroundColor: '#000' }} contentFit="contain" nativeControls={false} />;
}

export function PostMedia({ kind, sources, edit, width, height }: {
  kind: 'photos' | 'video'; sources: string[]; edit?: MediaEdit; width: number; height: number;
}) {
  if (kind === 'video') return <EditedVideo uri={sources[0]} edit={edit} width={width} height={height} />;
  const w = Math.min(width, (height * 720) / 1280);
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
      <Theme105Stage sources={sources} themeId={edit?.themeId ?? DEFAULT_THEME_ID} seconds={edit?.seconds ?? 2} width={w} />
    </View>
  );
}
