import { forwardRef, useImperativeHandle, useRef, type ComponentType } from 'react';
import { Platform, type ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';
import { colorSpecOf, skinOf } from '../../src/features/editor/motion';

type NativeProps = ViewProps & {
  beauty: number; color: Record<string, number> | null; facing: 'front' | 'back'; torch: boolean;
  onReady?: () => void; onCameraError?: (e: { nativeEvent: { message: string } }) => void;
};
type NativeRef = {
  takePicture(flash: boolean): Promise<string>;
  startRecording(mute: boolean, maxSeconds: number): Promise<string>;
  stopRecording(): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Native: ComponentType<any> | null = null;
if (Platform.OS === 'android') {
  try { Native = requireNativeViewManager('BeautyCamera'); } catch { Native = null; }
}
/** True when the native GPU beauty camera is linked into this build (Android only). */
export const beautyCameraAvailable = !!Native;

export interface BeautyCameraHandle {
  takePicture(flash: boolean): Promise<string>;
  record(mute: boolean, maxSeconds: number): Promise<string>;
  stop(): void;
}
export interface BeautyCameraProps extends ViewProps {
  /** 0..100 */
  beauty: number; filter: string; facing: 'front' | 'back'; torch: boolean;
  onReady?: () => void; onError?: (message: string) => void;
}

/** Maps the shared filter spec (colorSpecOf) to the shader's grade uniforms. */
function gradeOf(filter: string): Record<string, number> | null {
  const s = colorSpecOf(filter); const k = skinOf(filter);
  if (!s && !k) return null;
  const fx: Record<string, number> = k ? { skinWarm: k[0], skinLift: k[1], clarity: k[2] } : {};
  if (!s) return fx;
  return { ...fx, brightness: s.brightness, contrast: 1 + s.contrast, saturation: 1 + s.saturation / 100, r: s.r, g: s.g, b: s.b, warmth: 0 };
}

export const BeautyCamera = forwardRef<BeautyCameraHandle, BeautyCameraProps>(function BeautyCamera(
  { beauty, filter, facing, torch, onReady, onError, ...rest }, ref) {
  const n = useRef<NativeRef>(null);
  useImperativeHandle(ref, () => ({
    takePicture: (flash) => (n.current ? n.current.takePicture(flash) : Promise.reject(new Error('Camera is not ready yet.'))),
    record: (mute, max) => (n.current ? n.current.startRecording(mute, max) : Promise.reject(new Error('Camera is not ready yet.'))),
    stop: () => { void n.current?.stopRecording().catch(() => undefined); },
  }), []);
  const N = Native;
  if (!N) return null;
  return (
    <N ref={n} {...rest} beauty={beauty} color={gradeOf(filter)} facing={facing} torch={torch}
      onReady={() => onReady?.()} onCameraError={(e: { nativeEvent: { message: string } }) => onError?.(e.nativeEvent.message)} />
  );
});
