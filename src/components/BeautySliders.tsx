// GPUPixel beauty controls: Smoothing, Whitening, Thin face, Big eyes (0..1 each).
import { StyleSheet, Text, View } from 'react-native';
import type { BeautyLevels } from '../../modules/gpupixel-camera';
import { ThinSlider } from './ThinSlider';

const ROWS: { k: keyof BeautyLevels; label: string }[] = [
  { k: 'smoothing', label: 'Smoothing' }, { k: 'whitening', label: 'Whitening' }, { k: 'thinFace', label: 'Thin face' }, { k: 'bigEyes', label: 'Big eyes' },
];

export function BeautySliders({ levels, onChange, active }: { levels: BeautyLevels; onChange: (l: BeautyLevels) => void; active: boolean }) {
  return (
    <View style={s.wrap}>
      {!active && <Text style={s.note}>Beauty camera is not available on this device — normal camera in use.</Text>}
      {active && ROWS.map((r) => <ThinSlider key={r.k} label={r.label} value={levels[r.k]} onChange={(v) => onChange({ ...levels, [r.k]: v })} />)}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 4, paddingHorizontal: 8 },
  note: { color: '#fff', fontSize: 12, textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 8, borderRadius: 10 },
});
