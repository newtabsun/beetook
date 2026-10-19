// Host's live camera preview: the beauty camera fills whatever container it is placed in
// (fullscreen video live, a seat tile, or a competitor tile in the game VS card).
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { BeautyCamera } from '../../../modules/gpupixel-camera';
import { levelsOf, useBeauty } from '../../lib/beautyStore';

// memo + a stable `levels` object: a parent re-render must never push a new prop to the native camera.
export const HostCamera = memo(function HostCamera() {
  const [perm, request] = useCameraPermissions();
  useEffect(() => { if (perm && !perm.granted && perm.canAskAgain) void request(); }, [perm, request]);
  const beauty = useBeauty();
  const levels = useMemo(() => levelsOf(beauty), [beauty]);
  if (!perm?.granted) return null;
  return <BeautyCamera style={StyleSheet.absoluteFill} facing="front" torch={false} levels={levels} />;
});
