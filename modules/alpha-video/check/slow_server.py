# Test server with a bad line. Arguments: folder, port, kbit/s (0 = no limit), bytes after which every video connection is cut (0 = never), 'norange'.
import sys,os,time,threading,re,mimetypes
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
root,port,kbps=sys.argv[1],int(sys.argv[2]),float(sys.argv[3]); CUT=int(sys.argv[4]) if len(sys.argv)>4 else 0; RANGE=not (len(sys.argv)>5 and sys.argv[5]=='norange'); lock=threading.Lock(); t0=time.time()
class H(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def do_GET(s):
        p=s.path.split('?')[0]
        if p.endswith('.mp4') and os.path.exists('/tmp/q/offline'): s.connection.close(); return
        f=root+p
        if not os.path.isfile(f): f=root+'/index.html'
        n=os.path.getsize(f); a,b=0,n-1; m=RANGE and re.match(r'bytes=(\d+)-(\d*)',s.headers.get('Range','')); g='/gifts/' in p
        if m: a=int(m[1]); b=int(m[2]) if m[2] else b
        s.send_response(206 if m else 200); s.send_header('Content-Type',mimetypes.guess_type(f)[0] or 'application/octet-stream'); s.send_header('Content-Length',b-a+1); s.send_header('Accept-Ranges','bytes'); s.send_header('ETag','"%s-%d"'%(os.path.basename(f),n))
        if m: s.send_header('Content-Range',f'bytes {a}-{b}/{n}')
        s.send_header('Cache-Control','public, max-age=31536000, immutable' if g else 'no-cache'); s.end_headers(); mp4=p.endswith('.mp4'); T=time.time(); sent=0
        try:
            with open(f,'rb') as h:
                h.seek(a); left=b-a+1
                while left>0:
                    d=h.read(min(8192,left)); left-=len(d); sent+=len(d)
                    if mp4 and CUT and sent>CUT: s.connection.shutdown(2); break
                    if mp4 and kbps:
                        with lock: time.sleep(len(d)*8/kbps/1000)
                    s.wfile.write(d)
        except Exception: pass
        if mp4: print(f'   {T-t0:6.1f}-{time.time()-t0:6.1f}s {os.path.basename(p)} range={s.headers.get("Range")} sent {sent//1024} KB',flush=True)
ThreadingHTTPServer(('0.0.0.0',port),H).serve_forever()
