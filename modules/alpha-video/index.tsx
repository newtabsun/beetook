// Gift videos with real transparency (Android). On an app build without this module, and on iOS, `canPlay` is false.
import type { ComponentType } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

export interface AlphaVideoProps { /** Local file (phone) or address (web). */ uri: string; volume: number; /** First picture is on the screen; ms = length of the video (0 = unknown). */ onStart: (ms: number) => void; onEnd: () => void; onFail: (why: string) => void }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Native: ComponentType<any> | null = null;
if (Platform.OS === 'android' && requireOptionalNativeModule('AlphaVideo')) { try { Native = requireNativeViewManager('AlphaVideo'); } catch { Native = null; } }
export const canPlay = () => !!Native;

export function AlphaVideo({ uri, volume, onStart, onEnd, onFail }: AlphaVideoProps) {
  if (!Native) return null;
  return <Native style={StyleSheet.absoluteFill} path={uri} volume={volume} onStart={(e: { nativeEvent: { ms?: number } }) => onStart(e.nativeEvent.ms ?? 0)} onEnd={onEnd} onFail={(e: { nativeEvent: { message: string } }) => onFail(e.nativeEvent.message)} />;
}
