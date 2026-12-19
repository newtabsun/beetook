import AsyncStorage from '@react-native-async-storage/async-storage';

const DEVICE_ID_KEY = 'beetook.aiHost.deviceId';
let cached: Promise<string> | null = null;

const freshId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Stable per-install id used to identify guests on the ai-host server.
 * Resolved once and shared, so the very first request already carries it
 * (an id that was still loading caused "Unable to identify the user").
 */
export function getDeviceId(): Promise<string> {
  cached ??= (async () => {
    try {
      const stored = await AsyncStorage.getItem(DEVICE_ID_KEY);
      if (stored) return stored;
    } catch {
      // storage unavailable: fall back to an in-memory id for this run
    }
    const id = freshId();
    await AsyncStorage.setItem(DEVICE_ID_KEY, id).catch(() => undefined);
    return id;
  })();
  return cached;
}
