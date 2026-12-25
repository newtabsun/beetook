import { View } from 'react-native';
import { colors } from '../../theme';
import { DEFAULT_DUET_LAYOUT } from '../duet/DuetLayer';
import { duetBoxes, FH, FW, type Box, type DuetMode } from '../studio/model';

/** Where I am when the original fills the picture. */
export const REACT_AT = { x: 0.05, y: 0.1, scale: 0.34 };

/** Small drawing of a layout: orange = me. */
export function DuetIcon({ mode, on }: { mode: DuetMode; on?: boolean }) {
  const b = duetBoxes({ postId: '', url: '', username: '', ...(mode === 'react' ? REACT_AT : DEFAULT_DUET_LAYOUT), mode }); const q = 30 / FH;
  const one = (x: Box, c: string) => <View style={{ position: 'absolute', left: (FW / 2 + x.x - x.w / 2) * q, top: (FH / 2 + x.y - x.h / 2) * q, width: x.w * q, height: x.h * q, backgroundColor: c, borderRadius: x.r ? 2 : 0 }} />;
  const me = on ? '#7A3E00' : colors.primary; const other = on ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.55)';
  return <View style={{ width: FW * q, height: 30, borderRadius: 3, overflow: 'hidden', backgroundColor: on ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)' }}>{b.top === 'me' ? <>{one(b.other, other)}{one(b.me, me)}</> : <>{one(b.me, me)}{one(b.other, other)}</>}</View>;
}
