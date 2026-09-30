import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = 'input,textarea,select,button,[tabindex],*:focus,*:focus-visible{outline:none!important;box-shadow:none!important;-webkit-tap-highlight-color:transparent;}';
  document.head.appendChild(s);
}

registerRootComponent(App);
