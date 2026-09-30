import { Alert, Platform } from 'react-native';

/** Cross-platform message box (Alert.alert is a no-op on react-native-web). */
export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}
