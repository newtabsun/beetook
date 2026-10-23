// Imported first in index.ts: LiveKit's React Native globals (WebRTC, URL, streams, crypto shims) must be registered at
// app start, before livekit-client is evaluated anywhere (LiveKit RN setup requirement).
import { initLiveKit } from './livekit';

initLiveKit();
