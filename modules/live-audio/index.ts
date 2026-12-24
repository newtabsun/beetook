// Phone audio of a live (Android): volume keys, audio focus and what is set right now. Not on web; on an older app build
// without this module everything here does nothing.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface PhoneAudio { mode: string; focus: string; keys: string; volume: number; maxVolume: number; speaker: boolean; outputs: string; voice: boolean | null }
interface Native {
  start(): void; stop(): void; state(): PhoneAudio | null;
  addListener(e: 'onAudio', f: (x: { what: string }) => void): { remove(): void };
}
const N = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('LiveAudio') : null;
export const hasPhoneAudio = !!N;
export const startPhoneAudio = () => { try { N?.start(); } catch { /* optional */ } };
export const stopPhoneAudio = () => { try { N?.stop(); } catch { /* optional */ } };
export const phoneAudio = (): PhoneAudio | null => { try { return N?.state() ?? null; } catch { return null; } };
export const onPhoneAudio = (f: (what: string) => void) => { const s = N?.addListener('onAudio', (e) => f(e.what)); return () => s?.remove(); };
