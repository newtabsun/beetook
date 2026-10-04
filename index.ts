import { registerRootComponent } from 'expo';
import App from './App';
import { withErrorBoundary } from './src/components/CrashGuard';

registerRootComponent(withErrorBoundary(App));
