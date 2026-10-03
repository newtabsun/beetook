import { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';

type Listener = (msg: string) => void;
const listeners = new Set<Listener>();
let lastError: string | null = null;
let stage = 'starting JS…';
const stageListeners = new Set<(s: string) => void>();

/** Records the current startup step; shown on screen until the app reports 'ready'. */
export function setStage(next: string) {
  stage = next;
  stageListeners.forEach((l) => l(next));
}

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

type Tracker = { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void };

function installRejectionTracker() {
  const onUnhandled = (_id: number, e: unknown) => reportFatal(new Error(`Unhandled promise rejection: ${format(e)}`));
  const hermes = (globalThis as unknown as { HermesInternal?: Tracker }).HermesInternal;
  if (hermes?.enablePromiseRejectionTracker) {
    hermes.enablePromiseRejectionTracker({ allRejections: true, onUnhandled });
    return;
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('unhandledrejection', (ev: PromiseRejectionEvent) => onUnhandled(0, ev.reason));
  }
}

/** Rejects with a visible error if `p` does not settle within `ms`. */
export function withTimeout<T>(p: Promise<T>, label: string, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Startup step timed out after ${ms / 1000}s: ${label}`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function StageBar() {
  const [st, setSt] = useState(stage);
  useEffect(() => {
    stageListeners.add(setSt);
    return () => { stageListeners.delete(setSt); };
  }, []);
  if (st === 'ready') return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 24, alignItems: 'center' }}>
      <Text style={{ color: '#ff8a00', fontSize: 12, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>{st}</Text>
    </View>
  );
}

installGlobalHandler();
installRejectionTracker();

export function withCrashGuard(load: () => ComponentType | null) {
  let App: ComponentType | null | undefined;
  return function Guarded() {
    const [msg, setMsg] = useState<string | null>(lastError);
    useEffect(() => {
      listeners.add(setMsg);
      return () => { listeners.delete(setMsg); };
    }, []);
    if (App === undefined) App = load();
    const current = msg ?? lastError;
    if (current) return <ErrorView msg={current} />;
    if (!App) return <ErrorView msg="App component failed to load (undefined)." />;
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <Boundary><App /></Boundary>
        <StageBar />
      </View>
    );
  };
}
