// App-wide keyboard handling (native: Keyboard events, web: visualViewport), see useKeyboardPad.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

export function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      if (!vv) return;
      let raf = 0;
      const update = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const gap = Math.round(window.innerHeight - vv.height - vv.offsetTop);
          setH((p) => { const n = gap > 80 ? gap : 0; return p === n ? p : n; });
        });
      };
      vv.addEventListener('resize', update);
      vv.addEventListener('scroll', update);
      return () => { cancelAnimationFrame(raf); vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); };
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, (e) => setH(Math.round(e.endCoordinates.height)));
    const b = Keyboard.addListener(hideEvt, () => setH(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  return h;
}

/**
 * Bottom padding that puts content right above the keyboard, whatever the phone does with its window.
 * Some Android phones shrink the window for the keyboard, others draw the keyboard over it, and the reported window size does
 * not tell which: counting the keyboard on a window that had already shrunk pushed the live comment box to the top of the
 * screen. So the view itself is measured: only the part of the keyboard height that the view did NOT already lose is padded.
 * Put `onLayout` on the full-height view whose bottom gets the padding (the padding must not change that view's own height).
 */
export function useKeyboardPad(): { pad: number; open: boolean; onLayout: (e: LayoutChangeEvent) => void } {
  const kb = useKeyboardHeight();
  const m = useRef({ full: 0, now: 0, w: 0, kb: 0, t: null as ReturnType<typeof setTimeout> | null });
  const [pad, setPad] = useState(0);
  const compute = useCallback(() => {
    const c = m.current;
    const lost = Math.max(0, c.full - c.now);
    // iOS: the app-level KeyboardAvoidingView has already lifted everything. Web: a page either resizes or not, same rule.
    const next = c.kb > 0 ? Math.max(0, Math.round(c.kb - lost)) : 0;
    setPad((q) => (q === next ? q : next));
  }, []);
  /** Keyboard closed for a moment: the present height is the full height (rotation, split screen). */
  const settle = useCallback(() => {
    const c = m.current;
    if (c.t) clearTimeout(c.t);
    c.t = setTimeout(() => { c.t = null; if (!c.kb) c.full = c.now; }, 700);
  }, []);
  useEffect(() => { m.current.kb = kb; compute(); if (!kb) settle(); }, [kb, compute, settle]);
  useEffect(() => () => { const { t } = m.current; if (t) clearTimeout(t); }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { height, width } = e.nativeEvent.layout; const c = m.current;
    if (width !== c.w) { c.w = width; c.full = height; }
    c.now = height;
    // The window can shrink a moment BEFORE the keyboard is reported, so the largest recent height counts as full.
    c.full = Math.max(c.full, height);
    compute();
    if (!c.kb) settle();
  }, [compute, settle]);
  return { pad: Platform.OS === 'ios' ? 0 : pad, open: kb > 0, onLayout };
}

/** Pads its bottom so focused inputs and chat composers stay visible above the keyboard. */
export function KeyboardInset({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const h = useKeyboardHeight();
  const { pad, onLayout } = useKeyboardPad();
  const bottom = Platform.OS === 'ios' ? h : pad;
  return <View onLayout={onLayout} style={[{ flex: 1 }, style, bottom ? { paddingBottom: bottom } : null]}>{children}</View>;
}
