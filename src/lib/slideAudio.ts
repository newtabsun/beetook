// Looping soundtrack for photo slideshows (editor, previews, feed).
// Web: a real HTMLAudioElement (works with blob:/https: URLs; retries after the first user gesture when autoplay is blocked).
// Native: expo-audio player.
import { useAudioPlayer } from 'expo-audio';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

export function useSlideshowAudio(url: string | null, playing: boolean, muted: boolean) {
  const web = Platform.OS === 'web';
  const player = useAudioPlayer(web ? null : url);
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
      a.muted = muted;
      if (!playing) { a.pause(); return; }
      const retry = () => { void a.play().catch(() => undefined); };
      a.play().catch(() => { document.addEventListener('pointerdown', retry, { once: true }); });
      return () => document.removeEventListener('pointerdown', retry);
    }
    try {
      player.loop = true; player.volume = 1; player.muted = muted;
      if (playing && url) player.play(); else player.pause();
    } catch { /* released */ }
  }, [web, url, playing, muted, player]);
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);
}
