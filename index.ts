import { registerRootComponent } from 'expo';
import { installGlobalHandler, withCrashGuard } from './src/components/CrashGuard';

installGlobalHandler();

if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = 'input,textarea,select,button,[tabindex],*:focus,*:focus-visible{outline:none!important;box-shadow:none!important;-webkit-tap-highlight-color:transparent;}';
  document.head.appendChild(s);
}

// App is required lazily so module-init errors are shown on screen instead of closing the app.
registerRootComponent(withCrashGuard(() => require('./App').default));
