// CrashGuard must be imported first: it installs the global error handler at module init.
import { withCrashGuard } from './src/components/CrashGuard';
import { registerRootComponent } from 'expo';
import App from './App';

if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = 'input,textarea,select,button,[tabindex],*:focus,*:focus-visible{outline:none!important;box-shadow:none!important;-webkit-tap-highlight-color:transparent;}';
  document.head.appendChild(s);
}

registerRootComponent(withCrashGuard(App));
