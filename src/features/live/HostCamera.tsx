// Host's live camera preview: the beauty camera fills whatever container it is placed in
// (fullscreen video live, a seat tile, or a competitor tile in the game VS card).
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { BeautyCamera } from '../../../modules/gpupixel-camera';
import { levelsOf, useBeauty } from '../../lib/beautyStore';

export function HostCamera() {
  const [perm, request] = useCameraPermissions();
  useEffect(() => { if (perm && !perm.granted && perm.canAskAgain) void request(); }, [perm, request]);
  const levels = levelsOf(useBeauty());
  if (!perm?.granted) return null;
  return <BeautyCamera style={StyleSheet.absoluteFill} facing="front" torch={false} levels={levels} />;
}
