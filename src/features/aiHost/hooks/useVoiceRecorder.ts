import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createAudioPlayer,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioPlayer,
} from 'expo-audio';
import { ensureMicPermission, type MicPermission } from '../permissions';

export interface RecordedVoiceClip {
  base64: string;
  mimeType: string;
}

/**
 * Converts a local file/blob URI into raw base64 using standard fetch + FileReader.
 * Works across React Native (Android/iOS) and Expo Web without Node Buffer or extra packages.
 */
async function uriToBase64(uri: string): Promise<{ base64: string; mimeType: string }> {
  const response = await fetch(uri);
  const blob = await response.blob();
  const mimeType = blob.type || 'audio/mp4';

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { base64, mimeType };
}

/**
 * Single non-overlapping voice recorder & WAV player built strictly with expo-audio.
 */
export function useVoiceSession() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const playerRef = useRef<AudioPlayer | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const stopPlayback = useCallback(() => {
    if (playerRef.current) {
      try {
        playerRef.current.pause();
        playerRef.current.remove();
      } catch {
        // already released
      }
      playerRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const playBase64Audio = useCallback(
    async (base64: string, mimeType = 'audio/wav') => {
      if (!base64) return;
      // Guarantee single non-overlapping voice by clearing any prior clip first
      stopPlayback();

      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });

        const player = createAudioPlayer({
          uri: `data:${mimeType};base64,${base64}`,
        });
        playerRef.current = player;
        setIsSpeaking(true);

        const subscription = player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) {
            subscription.remove();
            if (playerRef.current === player) {
              try {
                player.remove();
              } catch {
                // ignore
              }
              playerRef.current = null;
              setIsSpeaking(false);
            }
          }
        });

        player.play();
      } catch {
        // Non-fatal: keep displayed text readable even if a device rejects data-URI playback
        stopPlayback();
      }
    },
    [stopPlayback]
  );

  const startRecording = useCallback(async (): Promise<MicPermission> => {
    stopPlayback();
    const perm = await ensureMicPermission();
    if (perm !== 'granted') return perm;
    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
      return 'granted';
    } catch {
      setIsRecording(false);
      return 'denied';
    }
  }, [recorder, stopPlayback]);

  const stopRecording = useCallback(async (): Promise<RecordedVoiceClip | null> => {
    if (!isRecording) return null;
    try {
      await recorder.stop();
      setIsRecording(false);
      const uri = recorder.uri;
      if (!uri) return null;
      return await uriToBase64(uri);
    } catch {
      setIsRecording(false);
      return null;
    }
  }, [isRecording, recorder]);

  useEffect(() => {
    return () => {
      stopPlayback();
      try {
        if (recorder.isRecording) {
          void recorder.stop();
        }
      } catch {
        // ignore unmount stop errors
      }
    };
  }, [recorder, stopPlayback]);

  return {
    isRecording,
    isSpeaking,
    startRecording,
    stopRecording,
    playBase64Audio,
    stopPlayback,
  };
}
