import React from 'react';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

interface DesuLogoSvgProps {
  size?: number;
}

/**
 * Stationary Bee Took / Desu emblem built purely with react-native-svg.
 * Matches Bee Took's warm amber/gold brand aesthetic.
 */
export const DesuLogoSvg: React.FC<DesuLogoSvgProps> = ({ size = 28 }) => (
  <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    <Defs>
      <LinearGradient id="desuAmber" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#fbbf24" />
        <Stop offset="1" stopColor="#f97316" />
      </LinearGradient>
    </Defs>
    <Rect x="2" y="2" width="60" height="60" rx="18" fill="#121214" stroke="url(#desuAmber)" strokeWidth="3" />
    <Path
      d="M24 18 L46 32 L24 46 Z"
      fill="url(#desuAmber)"
      stroke="#fbbf24"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <Circle cx="30" cy="32" r="4" fill="#121214" />
  </Svg>
);
