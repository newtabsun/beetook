import Svg, { Circle, Path } from 'react-native-svg';

export type IconName = 'heart' | 'comment' | 'bookmark' | 'share' | 'music' | 'search' | 'plus' | 'more' | 'eye' | 'gift';

const PATHS: Record<IconName, string[]> = {
  heart: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z'],
  comment: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z'],
  bookmark: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'],
  share: ['M9 17 4 12l5-5', 'M20 18v-2a4 4 0 0 0-4-4H4'],
  music: ['M9 18V5l12-2v13'],
  search: ['m21 21-4.3-4.3'],
  plus: ['M5 12h14', 'M12 5v14'],
  more: [],
  eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'],
  gift: ['M20 12v10H4V12', 'M2 7h20v5H2z', 'M12 22V7', 'M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z', 'M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z'],
};

export function Icon({ name, size = 24, color = '#fff', fill = 'none', strokeWidth = 2, flip }: {
  name: IconName; size?: number; color?: string; fill?: string; strokeWidth?: number; flip?: boolean;
}) {
  const p = { stroke: color, strokeWidth, fill, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={flip ? { transform: [{ scaleX: -1 }] } : undefined}>
      {PATHS[name].map((d) => <Path key={d} d={d} {...p} />)}
      {name === 'music' && (<><Circle cx={6} cy={18} r={3} {...p} /><Circle cx={18} cy={16} r={3} {...p} /></>)}
      {name === 'search' && <Circle cx={11} cy={11} r={8} {...p} />}
      {name === 'eye' && <Circle cx={12} cy={12} r={3} {...p} fill="none" />}
      {name === 'more' && [5, 12, 19].map((x) => <Circle key={x} cx={x} cy={12} r={1.6} fill={color} />)}
    </Svg>
  );
}
