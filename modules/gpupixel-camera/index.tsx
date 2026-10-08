// GPUPixel beauty camera (Android). The only camera: no fallback. Errors → silent restart ×3, then a Retry button.
import { forwardRef, useImperativeHandle, useRef, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';
import type { BeautyLevels, GpuPixelCameraHandle } from './types';

export type { BeautyLevels, GpuPixelCameraHandle } from './types';

type NativeRef = {
  setLevels(s: number, w: number, t: number, e: number): Promise<void>;
  takePicture(): Promise<string>;
  startRecording(mute: boolean, maxSeconds: number): Promise<string>;
  stopRecording(): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Native: ComponentType<any> | null = null;
try { Native = requireNativeViewManager('GpuPixelCamera'); } catch { Native = null; }

export interface GpuPixelCameraProps extends ViewProps {
  facing: 'front' | 'back'; torch: boolean; levels: BeautyLevels;
}

const MAX_RETRY = 3;

export const GpuPixelCamera = forwardRef<GpuPixelCameraHandle, GpuPixelCameraProps>(function GpuPixelCamera(
  { facing, torch, levels, style, ...rest }, ref) {
  const n = useRef<NativeRef>(null);
  const [gen, setGen] = useState(0);
  const [failed, setFailed] = useState(false);
  const tries = useRef(0);
  useImperativeHandle(ref, () => ({
    setLevels: (l) => { void n.current?.setLevels(l.smoothing, l.whitening, l.thinFace, l.bigEyes).catch(() => undefined); },
    takePicture: () => (n.current ? n.current.takePicture() : Promise.reject(new Error('Camera is not ready yet.'))),
    record: (mute, max) => (n.current ? n.current.startRecording(mute, max) : Promise.reject(new Error('Camera is not ready yet.'))),
    stop: () => { void n.current?.stopRecording().catch(() => undefined); },
  }), []);
  const onError = () => {
    if (tries.current < MAX_RETRY) { tries.current += 1; setTimeout(() => setGen((g) => g + 1), 400 * tries.current); }
    else setFailed(true);
  };
  const retry = () => { tries.current = 0; setFailed(false); setGen((g) => g + 1); };
  const N = Native;
  return (
    <View style={[style, { backgroundColor: '#000' }]} {...rest}>
      {N && !failed ? (
        <N key={gen} ref={n} style={StyleSheet.absoluteFill} facing={facing} torch={torch} smoothing={levels.smoothing} whitening={levels.whitening}
          thinFace={levels.thinFace} bigEyes={levels.bigEyes}
          onFirstFrame={() => { tries.current = 0; }} onCameraError={onError} />
      ) : (
        <View style={s.center}>
          <Pressable accessibilityLabel="Retry camera" onPress={retry} style={s.btn}><Text style={s.t}>Retry</Text></Pressable>
        </View>
      )}
    </View>
  );
});

const s = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  btn: { backgroundColor: '#FFA500', borderRadius: 22, paddingHorizontal: 26, paddingVertical: 11 },
  t: { color: '#000', fontWeight: '900' },
});
