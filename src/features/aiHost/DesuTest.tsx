// Only in the emulator check (EXPO_PUBLIC_DESU_URL): plain coloured pages under the real Desu, talking to a small test server.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DesuHost, openDesu } from './index';
import { DialogHost } from '../../components/DialogHost';
import { setGuest } from '../../lib/guest';

setGuest(true);
const COLORS = ['#7f1d1d', '#14532d', '#1e3a8a', '#713f12'];
export function DesuTest() {
  const [n, setN] = useState(0);
  return (
    <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ flex: 1, backgroundColor: COLORS[n % 4], alignItems: 'center', gap: 30, paddingTop: 60 }}>
        <Text style={{ color: '#fff', fontSize: 60, fontWeight: '900' }}>PAGE {n}</Text>
        <Pressable onPress={() => setN(n + 1)}><Text style={{ color: '#fff', fontSize: 24 }}>Next page</Text></Pressable>
        <Pressable onPress={openDesu}><Text style={{ color: '#fff', fontSize: 24 }}>Open Desu</Text></Pressable>
      </View>
      <DesuHost /><DialogHost />
    </SafeAreaView></SafeAreaProvider>
  );
}
