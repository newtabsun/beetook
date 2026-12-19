import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

export type MicPermission = 'granted' | 'denied' | 'blocked';

let pending: Promise<MicPermission> | null = null;

/**
 * Checks the microphone grant first and only shows the system dialog when it can still be asked.
 * A granted permission is never asked again; a permanently denied one returns 'blocked' (open Settings).
 */
export function ensureMicPermission(): Promise<MicPermission> {
  pending ??= (async (): Promise<MicPermission> => {
    try {
      const current = await getRecordingPermissionsAsync();
      if (current.granted) return 'granted';
      if (current.canAskAgain === false) return 'blocked';
      const asked = await requestRecordingPermissionsAsync();
      if (asked.granted) return 'granted';
      return asked.canAskAgain === false ? 'blocked' : 'denied';
    } catch {
      return 'denied';
    } finally {
      pending = null;
    }
  })();
  return pending;
}
