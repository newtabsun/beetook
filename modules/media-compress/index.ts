import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface Native { compress(uri: string, bitrate: number): Promise<string> }
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('MediaCompress') : null;

/** Android-only Media3 compression (≤1080p, ~4 Mbps). Returns the original URI on any failure or other platforms. */
export async function compressVideo(uri: string): Promise<string> {
  if (!native) return uri;
  try { return await native.compress(uri, 4_000_000); } catch { return uri; }
}
