# Stands in for the Desu server during the emulator check: streams words cut in the middle of letters and voice in pieces.
import base64, json, time
T0 = time.time()
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
VOICE = base64.b64encode(open('beep.mp3', 'rb').read()).decode()
TEXT = 'ሰላም! ገፁን አያለሁ። Next page የሚለውን ይንኩ።'
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):  # how loud is it? "until" holds the moment when the person stops talking
        try: talks = time.time() < float(open('until').read())
        except Exception: talks = False
        b = str((-35 if int(time.time() * 5) % 3 == 0 else -18) if talks else -58).encode()
        self.send_response(200); self.send_header('content-length', str(len(b))); self.send_header('cache-control', 'no-store'); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        d = json.loads(self.rfile.read(int(self.headers['content-length'])))
        img, snd = d.get('image'), d.get('audio')
        print('REQ', round(time.time() - T0, 1), d['action'], 'talk', d.get('talk'), 'stream', d.get('stream'), 'screen', d.get('screenFrame'), 'image', len(img['base64']) if img else 0, 'audio', (snd['mimeType'], len(snd['base64'])) if snd else 0, 'platform', d.get('platform'), flush=True)
        if img: open('frame.jpg', 'wb').write(base64.b64decode(img['base64']))
        if snd: open('voice.m4a', 'wb').write(base64.b64decode(snd['base64']))
        self.send_response(200)
        if d['action'] == 'greet':
            b = json.dumps({'replyText': 'Hello from the test server', 'voicePersona': 'young_male', 'audioBase64': VOICE, 'audioMimeType': 'audio/mpeg'}).encode()
            self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        self.send_header('content-type', 'application/x-ndjson'); self.end_headers()
        lines = [{'t': 'start'}] + [{'t': 'delta', 'text': TEXT[i:i + 6]} for i in range(0, len(TEXT), 6)] + [{'t': 'audio', 'i': 1, 'b64': VOICE, 'mime': 'audio/mpeg'}, {'t': 'end', 'replyText': TEXT, 'voicePersona': 'young_male', 'left': 4, 'limit': 5, 'voices': 2}, {'t': 'audio', 'i': 0, 'b64': VOICE, 'mime': 'audio/mpeg'}]
        for x in lines:
            raw = (json.dumps(x, ensure_ascii=False) + '\n').encode(); step = 7 if len(raw) < 500 else 4096
            for i in range(0, len(raw), step): self.wfile.write(raw[i:i + step]); self.wfile.flush(); time.sleep(0.01)
ThreadingHTTPServer(('0.0.0.0', 8123), H).serve_forever()
