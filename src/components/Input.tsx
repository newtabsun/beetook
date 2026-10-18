// One input look for the whole app: no outline border anywhere. Focus and error are shown with
// the fill colour instead, so a form never shows a white (or orange) box around its fields.
import { useState } from 'react';
import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

const ACCENT = '#FFA500';
const DANGER = '#FF3B30';

export const inputStyles = StyleSheet.create({
  base: {
    minHeight: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)',
    color: '#fff', paddingHorizontal: 12, paddingVertical: 10, fontSize: 14,
  },
  focus: { backgroundColor: 'rgba(255,165,0,0.12)' },
  error: { backgroundColor: 'rgba(255,59,48,0.14)' },
});

/** Text input used by every form in the app. `error` turns the fill red; focus turns it amber. */
export function AppInput({ error, style, onFocus, onBlur, placeholderTextColor, ...rest }: TextInputProps & { error?: boolean }) {
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      {...rest}
      placeholderTextColor={placeholderTextColor ?? 'rgba(255,255,255,0.35)'}
      onFocus={(e) => { setFocus(true); onFocus?.(e); }}
      onBlur={(e) => { setFocus(false); onBlur?.(e); }}
      style={[inputStyles.base, focus && !error && inputStyles.focus, error && inputStyles.error, style]}
    />
  );
}

export const ACCENT_COLOR = ACCENT;
