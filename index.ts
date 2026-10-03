// CrashGuard is imported first and the root is registered BEFORE App's module graph is evaluated,
// so any module-init error is shown on screen instead of leaving a blank native window.
import { withCrashGuard, reportFatal, setStage } from './src/components/CrashGuard';
import { registerRootComponent } from 'expo';
import type { ComponentType } from 'react';

if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = 'input,textarea,select,button,[tabindex],*:focus,*:focus-visible{outline:none!important;box-shadow:none!important;-webkit-tap-highlight-color:transparent;}';
  document.head.appendChild(s);
}

function loadApp(): ComponentType | null {
  setStage('loading App modules…');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require('./App');
    if (!m || !m.default) throw new Error(`App module has no default export (keys: ${Object.keys(m ?? {}).join(', ') || 'none'})`);
    setStage('App modules loaded');
    return m.default as ComponentType;
  } catch (e) {
    reportFatal(e);
    return null;
  }
}

registerRootComponent(withCrashGuard(loadApp));
