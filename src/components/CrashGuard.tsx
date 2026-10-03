import { Component, useEffect, useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';

type Listener = (msg: string) => void;
const listeners = new Set<Listener>();
let lastError: string | null = null;

function format(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}\n\n${e.stack ?? ''}`;
  return String(e);
}

export function reportFatal(e: unknown) {
  lastError = format(e);
  listeners.forEach((l) => l(lastError as string));
}

type ErrorUtilsT = {
  getGlobalHandler: () => (e: unknown, fatal?: boolean) => void;
  setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void;
};

export function installGlobalHandler() {
  const eu = (globalThis as unknown as { ErrorUtils?: ErrorUtilsT }).ErrorUtils;
  if (!eu) return;
  const prev = eu.getGlobalHandler();
  eu.setGlobalHandler((e, fatal) => {
    reportFatal(e);
    if (!fatal) prev(e, fatal);
  });
}

function ErrorView({ msg }: { msg: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#000', paddingTop: 48, paddingHorizontal: 16 }}>
      <Text style={{ color: '#ff8a00', fontSize: 20, fontWeight: '700', marginBottom: 12 }}>
        Bee Took startup error
      </Text>
      <Text style={{ color: '#fff', marginBottom: 12 }}>Please screenshot this screen and send it to support.</Text>
      <ScrollView>
        <Text selectable style={{ color: '#fff', fontFamily: 'monospace', fontSize: 12 }}>{msg}</Text>
      </ScrollView>
    </View>
  );
}

class Boundary extends Component<{ children: ReactNode }, { msg: string | null }> {
  state = { msg: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { msg: format(e) };
  }
  render() {
    return this.state.msg ? <ErrorView msg={this.state.msg} /> : this.props.children;
  }
}

export function withCrashGuard(load: () => React.ComponentType) {
  return function Guarded() {
    const [msg, setMsg] = useState<string | null>(lastError);
    useEffect(() => {
      listeners.add(setMsg);
      return () => { listeners.delete(setMsg); };
    }, []);
    if (msg) return <ErrorView msg={msg} />;
    let App: React.ComponentType;
    try {
      App = load();
    } catch (e) {
      return <ErrorView msg={format(e)} />;
    }
    return <Boundary><App /></Boundary>;
  };
}
