import { showToast } from '../components/DialogHost';
import { safeMessage } from './errors';

/** In-app message card (never a browser/system dialog). Technical details never reach the user. */
export function notify(title: string, message?: string) {
  showToast(title, safeMessage(message));
}
