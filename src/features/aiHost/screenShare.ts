import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { AiHostImageInput } from './types';

interface NativeScreenCapture {
  requestPermission(): Promise<boolean>;
  captureFrame(): Promise<{ base64: string; mimeType: string } | null>;
  stop(): Promise<void>;
  isSharing(): boolean;
  addListener(name: 'onStopped', fn: () => void): { remove(): void };
}

const native =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<NativeScreenCapture>('ScreenCapture')
    : null;

/** True when this platform/build can share the screen with Desu. */
export function canShareScreen(): boolean {
  if (Platform.OS === 'android') return native != null;
  if (Platform.OS === 'web') {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function'
    );
  }
  return false;
}

/** One shared-screen session (native MediaProjection on Android, getDisplayMedia on web). */
export interface ScreenShareSession {
  start(): Promise<boolean>;
  stop(): void;
  captureFrame(): Promise<AiHostImageInput | null>;
  /** Called when sharing ends from outside the app (the system bar, the browser bar). */
  onEnded(fn: () => void): () => void;
}

const MAX_FRAME_WIDTH = 720;

export function createScreenShareSession(): ScreenShareSession {
  if (Platform.OS === 'android' && native) {
    return {
      async start() {
        try {
          return await native.requestPermission();
        } catch {
          return false;
        }
      },
      stop() {
        void native.stop().catch(() => undefined);
      },
      async captureFrame() {
        try {
          const frame = await native.captureFrame();
          if (!frame?.base64) return null;
          return { base64: frame.base64, mimeType: frame.mimeType || 'image/jpeg' };
        } catch {
          return null;
        }
      },
      onEnded(fn) {
        const l = native.addListener('onStopped', fn);
        return () => l.remove();
      },
    };
  }

  // Web: the browser shows its own "share your screen" picker (explicit user consent).
  let stream: MediaStream | null = null;
  let video: HTMLVideoElement | null = null;
  let ended: (() => void) | null = null;

  const cleanup = () => {
    try {
      stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // already stopped
    }
    stream = null;
    if (video) {
      try {
        video.srcObject = null;
        video.remove();
      } catch {
        // ignore
      }
      video = null;
    }
  };

  return {
    async start() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) return false;
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
        stream = s;
        const v = document.createElement('video');
        v.srcObject = s;
        v.muted = true;
        v.playsInline = true;
        v.style.position = 'fixed';
        v.style.opacity = '0';
        v.style.pointerEvents = 'none';
        document.body.appendChild(v);
        video = v;
        await v.play().catch(() => undefined);
        s.getVideoTracks()[0]?.addEventListener('ended', () => { cleanup(); ended?.(); });
        return true;
      } catch {
        cleanup();
        return false;
      }
    },
    stop() {
      cleanup();
    },
    onEnded(fn) {
      ended = fn;
      return () => { ended = null; };
    },
    async captureFrame() {
      const v = video;
      if (!v || !v.videoWidth || !v.videoHeight) return null;
      try {
        const scale = Math.min(1, MAX_FRAME_WIDTH / v.videoWidth);
        const w = Math.max(1, Math.round(v.videoWidth * scale));
        const h = Math.max(1, Math.round(v.videoHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(v, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        const idx = dataUrl.indexOf(',');
        const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
        if (!base64) return null;
        return { base64, mimeType: 'image/jpeg' };
      } catch {
        return null;
      }
    },
  };
}
