// Gift videos with real transparency (Android). On an app build without this module, and on iOS, `canPlay` is false.
import type { ComponentType } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

export interface AlphaVideoProps { /** Local file (phone) or address (web). */ uri: string; volume: number; /** Browser only: put together without WebGL. */ simple?: boolean; /** The first picture is on the screen. */ onStart: () => void; /** NEAR_END_MS before the end, by the clock of the video itself. */ onNearEnd: () => void; onEnd: () => void; onFail: (why: string) => void }

export const NEAR_END_MS = 580; // the same number stands in AlphaVideoView.kt
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Native: ComponentType<any> | null = null;
if (Platform.OS === 'android' && requireOptionalNativeModule('AlphaVideo')) { try { Native = requireNativeViewManager('AlphaVideo'); } catch { Native = null; } }
export const canPlay = () => !!Native;

export function AlphaVideo({ uri, volume, onStart, onNearEnd, onEnd, onFail }: AlphaVideoProps) {
  if (!Native) return null;
  return <Native style={StyleSheet.absoluteFill} path={uri} volume={volume} onStart={onStart} onNearEnd={onNearEnd} onEnd={onEnd} onFail={(e: { nativeEvent: { message: string } }) => onFail(e.nativeEvent.message)} />;
}
