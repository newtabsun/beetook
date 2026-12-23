// Silent upload safety check: 5 frames from the middle of a video are classified on the server
// while the upload runs. The user never sees this step; only a blocked video shows a message.
import { Platform } from 'react-native';
import * as VideoThumbnails from 'expo-video-thumbnails';
import * as ImageManipulator from 'expo-image-manipulator';
import { createVideoPlayer } from 'expo-video';
import { moderateFrames } from '../features/aiHost/api/aiHostClient';
import { SUPPORT_EMAIL } from '../features/legal/legalContent';
import type { AiHostImageInput } from '../features/aiHost/types';

export const UNCHECKED_CONTENT_MESSAGE = 'This video could not be checked, so it was not posted. Please try again.';

/** The video itself was refused. Posting is paused until `until` (null = no pause, for example for admins). */
export class ContentBlockedError extends Error {
  constructor(public until: string | null) { super('Upload blocked: this video contains sexual content, which is not allowed on Bee Took.'); }
}
/** The account may not post right now (after a blocked video, or by an admin). `until` null = no end date. */
export class PostingPausedError extends Error {
  constructor(public until: string | null, public reason: string) { super('Posting is paused for your account.'); }
}

export function isContentBlocked(e: unknown): e is ContentBlockedError {
  return e instanceof ContentBlockedError;
}

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Text for the card people must close with OK. Null for every other error. */
export function blockedCard(e: unknown): { title: string; message: string } | null {
  const appeal = `If you think this is a mistake, write to ${SUPPORT_EMAIL}.\nስህተት ነው ብለው ካሰቡ በዚህ ኢሜይል ይጻፉልን።`;
  if (e instanceof ContentBlockedError) {
    const pause = e.until ? `\n\nYou cannot post for 24 hours, until ${when(e.until)}.\nለ24 ሰዓት መለጠፍ አይችሉም።` : '';
    return { title: 'Video not allowed\nቪዲዮው አልተፈቀደም', message: `This video was not posted because it contains sexual content, which is not allowed on Bee Took.\nቪዲዮው በ Bee Took የተከለከለ ወሲባዊ ይዘት ስላለው አልተለጠፈም።${pause}\n\n${appeal}` };
  }
  if (e instanceof PostingPausedError) {
    const end = e.until ? `You can post again after ${when(e.until)}.\nከዚህ ሰዓት በኋላ እንደገና መለጠፍ ይችላሉ።` : 'Posting is blocked for your account.\nመለጠፍ ለአካውንትዎ ታግዷል።';
    return { title: 'Posting is paused\nመለጠፍ ለጊዜው ታግዷል', message: `${e.reason ? `Reason: ${e.reason}\n\n` : ''}${end}\n\nYou can still save this post as a draft.\nልጥፉን እንደ draft ማስቀመጥ ይችላሉ።\n\n${appeal}` };
  }
  return null;
}

const MIDDLE = [0.4, 0.45, 0.5, 0.55, 0.6];
const FRAME_WIDTH = 384;

function nativeDuration(uri: string): Promise<number> {
  return new Promise((resolve) => {
    let player: ReturnType<typeof createVideoPlayer>;
    try {
      player = createVideoPlayer(uri);
      player.muted = true;
    } catch {
      resolve(0);
      return;
    }
    let done = false;
    let sub: { remove: () => void } | null = null;
    const finish = (d: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub?.remove();
      try { player.release(); } catch { /* already released */ }
      resolve(Number.isFinite(d) ? d : 0);
    };
    const timer = setTimeout(() => finish(player.duration || 0), 6000);
    sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') finish(player.duration || 0);
      else if (status === 'error') finish(0);
    });
    if (player.status === 'readyToPlay') finish(player.duration || 0);
  });
}

async function nativeFrames(uri: string): Promise<AiHostImageInput[]> {
  const dur = await nativeDuration(uri);
  const times = dur > 1 ? MIDDLE.map((f) => Math.round(dur * f * 1000)) : [500, 1000, 1500, 2000, 2500];
  const out: AiHostImageInput[] = [];
  for (const time of times) {
    try {
      const thumb = await VideoThumbnails.getThumbnailAsync(uri, { time, quality: 0.6 });
      const img = await ImageManipulator.ImageManipulator.manipulate(thumb.uri).resize({ width: FRAME_WIDTH }).renderAsync();
      const saved = await img.saveAsync({ compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (saved.base64) out.push({ base64: saved.base64, mimeType: 'image/jpeg' });
    } catch {
      // skip unreadable frame
    }
  }
  return out;
}

function webFrames(uri: string): Promise<AiHostImageInput[]> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous';
    const out: AiHostImageInput[] = [];
    let times: number[] = [];
    let i = 0;
    const done = () => { clearTimeout(timer); v.removeAttribute('src'); v.load(); resolve(out); };
    const timer = setTimeout(done, 20000);
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
      times = MIDDLE.map((f) => d * f);
      v.currentTime = times[0];
    };
    v.onseeked = () => {
      try {
        const c = document.createElement('canvas');
        const scale = Math.min(1, FRAME_WIDTH / (v.videoWidth || FRAME_WIDTH));
        c.width = Math.max(1, Math.round((v.videoWidth || FRAME_WIDTH) * scale));
        c.height = Math.max(1, Math.round((v.videoHeight || FRAME_WIDTH) * scale));
        c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.6);
        const b64 = url.slice(url.indexOf(',') + 1);
        if (b64) out.push({ base64: b64, mimeType: 'image/jpeg' });
      } catch { /* tainted or unreadable frame */ }
      i += 1;
      if (i < times.length) v.currentTime = times[i]; else done();
    };
    v.onerror = done;
    v.src = uri;
  });
}

/**
 * Throws when the video is blocked, or when it could not be verified after a second try, so nothing is published unchecked.
 * Processed streams (.m3u8) belong to posts that were already checked when they were first published.
 */
export async function assertVideoAllowed(uri: string): Promise<void> {
  if (/\.m3u8(\?|$)/.test(uri)) return;
  let frames: AiHostImageInput[] = [];
  try { frames = Platform.OS === 'web' ? await webFrames(uri) : await nativeFrames(uri); } catch { frames = []; }
  let result = await moderateFrames(frames);
  if (result.verdict === 'unchecked' && frames.length) {
    await new Promise((r) => setTimeout(r, 1500));
    result = await moderateFrames(frames);
  }
  if (result.verdict === 'sexual') throw new ContentBlockedError(result.blockedUntil ?? null);
  if (result.verdict === 'unchecked') throw new Error(UNCHECKED_CONTENT_MESSAGE);
}
