// In the browser the video element loads the file itself and the browser keeps it for a year.
import { giftVideo, type GiftArt } from '../../lib/gifts';

const asked = new Set<string>();
export function giftFile(art: GiftArt): Promise<string> { return Promise.resolve(giftVideo(art)); }
export function warmGiftFile(art: GiftArt) { if (asked.has(art.src)) return; asked.add(art.src); void fetch(giftVideo(art)).then((r) => r.blob()).catch(() => asked.delete(art.src)); }
