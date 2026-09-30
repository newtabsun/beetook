import { showToast } from '../components/DialogHost';

/** In-app message card (never a browser/system dialog). */
export function notify(title: string, message?: string) {
  showToast(title, message);
}
