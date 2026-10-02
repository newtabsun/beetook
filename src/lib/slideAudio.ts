// Looping soundtrack for photo slideshows (editor, previews, feed).
// Web: a real HTMLAudioElement (works with blob:/https: URLs; retries after the first user gesture when autoplay is blocked).
// Native: expo-audio player.
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** Returns seek(t): moves the soundtrack to t seconds (wrapped to its length). */
export function useSlideshowAudio(url: string | null, playing: boolean, muted: boolean, volume = 1): (t: number) => void {
  const web = Platform.OS === 'web';
  const player = useAudioPlayer(web ? null : url);
  const status = useAudioPlayerStatus(player);
  const loaded = web || !!status?.isLoaded;
  useEffect(() => {
    if (web || !url) return;
    // Without this, iOS silent switch mutes playback and Android may route to a ducked stream.
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'doNotMix' }).catch(() => undefined);
  }, [web, url]);
  const el = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!web || !url) return;
    const a = new Audio(url);
    a.loop = true; a.volume = 1; a.preload = 'auto';
    a.setAttribute('data-slide-audio', '');
    a.style.display = 'none';
    document.body.appendChild(a);
    el.current = a;
    return () => { a.pause(); a.removeAttribute('src'); a.load(); a.remove(); el.current = null; };
  }, [web, url]);
  useEffect(() => {
    if (web) {
      const a = el.current;
      if (!a) return;
      a.muted = muted; a.volume = Math.max(0, Math.min(1, volume));
      if (!playing) { a.pause(); return; }
      const retry = () => { void a.play().catch(() => undefined); };
      a.play().catch(() => { document.addEventListener('pointerdown', retry, { once: true }); });
      return () => document.removeEventListener('pointerdown', retry);
    }
    try {
      player.loop = true; player.volume = Math.max(0, Math.min(1, volume)); player.muted = muted;
      if (playing && url && loaded) player.play(); else player.pause();
    } catch { /* released */ }
  }, [web, url, playing, muted, volume, player, loaded]);
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);
  return (t: number) => {
    if (web) { const a = el.current; if (a) { const d = a.duration; a.currentTime = d && isFinite(d) ? t % d : t; } return; }
    try { const d = player.duration; void player.seekTo(d ? t % d : t); } catch { /* released */ }
  };
}
