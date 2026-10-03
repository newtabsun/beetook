import { registerRootComponent } from 'expo';
import App from './App';
import { withErrorBoundary } from './src/components/CrashGuard';

if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = 'input,textarea,select,button,[tabindex],*:focus,*:focus-visible{outline:none!important;box-shadow:none!important;-webkit-tap-highlight-color:transparent;}';
  document.head.appendChild(s);
}

registerRootComponent(withErrorBoundary(App));
