// GPUPixel beauty camera (Android only). Returns null elsewhere / when not linked so callers use expo-camera.
import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentType } from 'react';
import { Platform, type ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';

type NativeRef = {
  setLevels(s: number, w: number, t: number, e: number): Promise<void>;
  takePicture(): Promise<string>;
  startRecording(mute: boolean, maxSeconds: number): Promise<string>;
  stopRecording(): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Native: ComponentType<any> | null = null;
if (Platform.OS === 'android') {
  try { Native = requireNativeViewManager('GpuPixelCamera'); } catch { Native = null; }
}
export const gpuPixelAvailable = !!Native;

export type BeautyLevels = { smoothing: number; whitening: number; thinFace: number; bigEyes: number };

export interface GpuPixelCameraHandle {
  /** Live update while dragging (no prop change, no re-render, no native reinit). */
  setLevels(l: BeautyLevels): void;
  takePicture(): Promise<string>;
  record(mute: boolean, maxSeconds: number): Promise<string>;
  stop(): void;
}
export interface GpuPixelCameraProps extends ViewProps {
  facing: 'front' | 'back'; torch: boolean; levels: BeautyLevels;
  onReady?: () => void; onError?: (message: string) => void;
}

/** First frame must arrive within 3 s, otherwise onError fires (caller falls back to expo-camera). */
export const GpuPixelCamera = forwardRef<GpuPixelCameraHandle, GpuPixelCameraProps>(function GpuPixelCamera(
  { facing, torch, levels, onReady, onError, ...rest }, ref) {
  const n = useRef<NativeRef>(null);
  useImperativeHandle(ref, () => ({
    setLevels: (l) => { void n.current?.setLevels(l.smoothing, l.whitening, l.thinFace, l.bigEyes).catch(() => undefined); },
    takePicture: () => (n.current ? n.current.takePicture() : Promise.reject(new Error('Camera is not ready yet.'))),
    record: (mute, max) => (n.current ? n.current.startRecording(mute, max) : Promise.reject(new Error('Camera is not ready yet.'))),
    stop: () => { void n.current?.stopRecording().catch(() => undefined); },
  }), []);
  const shown = useRef(false);
  const errRef = useRef(onError); errRef.current = onError;
  useEffect(() => {
    shown.current = false;
    const t = setTimeout(() => { if (!shown.current) errRef.current?.('No GPUPixel frame within 3s'); }, 3000);
    return () => clearTimeout(t);
  }, [facing]);
  const N = Native;
  if (!N) return null;
  return (
    <N ref={n} {...rest} facing={facing} torch={torch} smoothing={levels.smoothing} whitening={levels.whitening}
      thinFace={levels.thinFace} bigEyes={levels.bigEyes}
      onFirstFrame={() => { shown.current = true; onReady?.(); }}
      onCameraError={(e: { nativeEvent: { message: string } }) => onError?.(e.nativeEvent.message)} />
  );
});
