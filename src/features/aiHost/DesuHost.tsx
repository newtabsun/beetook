import { useCallback, useEffect, useRef, useState } from 'react';
import { AiHostScreen } from './AiHostScreen';
import { ScreenPermissionModal } from './components/ScreenPermissionModal';
import { OrbPlace, setOrb } from './DesuOrb';
import { setDesuMode, useDesuMode, useIsDesuAway } from './desuStore';
import { useDesu } from './useDesu';
import { useAudible } from '../../lib/media';

/** Mounted once above all pages: a talk (and the shared screen) goes on while the person moves through the app. */
export function DesuHost() {
  const mode = useDesuMode();
  useEffect(() => () => setDesuMode('closed'), []);
  return <>{mode !== 'closed' && <Desu full={mode === 'full'} />}<OrbPlace /></>;
}

function Desu({ full }: { full: boolean }) {
  const d = useDesu();
  const away = useIsDesuAway();
  const [consent, setConsent] = useState(false);
  // Videos are silent while Desu listens or speaks, and on his own page.
  useAudible(full || d.isTalking || d.isRecording || d.isSpeaking);

  const latest = useRef(d); latest.current = d;
  const minimize = useCallback(() => setDesuMode('mini'), []);
  const close = useCallback(() => { latest.current.stopPlayback(); setDesuMode('closed'); }, []);
  const share = useCallback(async (asked = false) => {
    if (latest.current.sharing) { latest.current.stopShare(); return; }
    if (!asked && latest.current.needsConsent()) { setConsent(true); return; }
    setConsent(false);
    // Allowed → Desu makes himself small at once, so the person can open the page they need help with.
    if (await latest.current.startShare()) setDesuMode('mini');
  }, []);

  const hidden = full || away;
  useEffect(() => { setOrb(hidden ? null : { d, onExpand: () => setDesuMode('full'), onClose: close, onShare: () => void share() }); });
  useEffect(() => () => setOrb(null), []);
  useEffect(() => { if (away && !full) { latest.current.micOff(); void latest.current.cancelListening(); latest.current.stopPlayback(); } }, [away, full]);

  return (<>
    {full && <AiHostScreen d={d} onClose={close} onMinimize={minimize} onShare={() => void share()} />}
    <ScreenPermissionModal visible={consent} reason="Desu reads the page you are on and tells you what to tap." hasNativeScreenShare={d.canShare} hasImagePicker
      onAllowScreenShare={() => void share(true)} onUploadScreenshot={() => { setConsent(false); setDesuMode('full'); void d.pickImage(); }} onDecline={() => setConsent(false)} />
  </>);
}
