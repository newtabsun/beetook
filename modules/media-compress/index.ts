import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface RenderSpec {
  segments?: { s: number; e: number }[];
  speed?: number;
  volume?: number;
  /** false = original video audio removed ("Use this sound"). */
  keepOriginal?: boolean;
  soundUrl?: string;
  soundVolume?: number;
  bitrate?: number;
  /** GPU beauty strength 0..1 (skin smoothing). */
  beauty?: number;
  /** Filter skin params [skinWarm, skinLift, clarity] (shader-side). */
  skin?: number[] | null;
  /** Filter bake (see colorSpecOf in editor/motion.ts). */
  color?: { brightness: number; contrast: number; saturation: number; hue: number; r: number; g: number; b: number } | null;
}
interface Native {
  compress(uri: string, bitrate: number): Promise<string>;
  render(uri: string, spec: RenderSpec): Promise<string>;
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('MediaCompress') : null;

/** Android-only Media3 compression (≤1080p, ~4 Mbps). Returns the original URI on any failure or other platforms. */
export async function compressVideo(uri: string): Promise<string> {
  if (!native) return uri;
  try { return await native.compress(uri, 8_000_000); } catch { return uri; }
}

/** Android-only on-device mux (segments + speed + sound → one MP4). Returns null when unavailable or failed. */
export async function renderVideo(uri: string, spec: RenderSpec): Promise<string | null> {
  if (!native?.render) return null;
  try { return await native.render(uri, { bitrate: 8_000_000, ...spec }); } catch { return null; }
}
