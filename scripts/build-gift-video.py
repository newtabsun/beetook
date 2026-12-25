#!/usr/bin/env python3
"""Turns a green-screen video into a gift video with real transparency.

  python3 scripts/build-gift-video.py <video.mp4> <art name, e.g. royal_lion_1> <start s> <length s> [still s]

public/gifts/<art>.mp4     one ordinary H.264 file, 1088x1280: on the left the picture (colours already weighted by opacity,
                           720x1280), on the right its transparency (360x640, white = solid). The app puts both together.
public/gifts/<art>-s.webp  gift list, public/gifts/<art>-l.webp  shown instead when the video cannot play.
"""
import pathlib, subprocess, sys
import cv2, numpy as np
def frames(f,ss,t,w=720,h=1280):
    p=subprocess.Popen(['ffmpeg','-loglevel','error','-ss',str(ss),'-i',f,'-t',str(t),'-vf','scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE)
    while True:
        b=p.stdout.read(w*h*3)
        if len(b)<w*h*3: break
        yield np.frombuffer(b,np.uint8).reshape(h,w,3)
def key(im):
    """-> straight colour removed: (premultiplied RGB float, alpha float)"""
    f=im.astype(np.float32); R,G,B=f[...,0],f[...,1],f[...,2]
    m=(G-np.maximum(R,B)); bgm=m>150; bg=np.array([np.median(f[...,k][bgm]) for k in range(3)],np.float32)
    span=bg[1]-max(bg[0],bg[2]); a=1-m/span
    raw=a.copy(); a=np.clip((a-.06)/(.92-.06),0,1)
    # inside of the figure: small green stones and reflections stay solid, real gaps (pure background colour) stay open
    core=cv2.morphologyEx((a>.9).astype(np.uint8),cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    n,l,st,_=cv2.connectedComponentsWithStats(1-core,connectivity=4)
    low=np.full(n,1.,np.float32); np.minimum.at(low,l.ravel(),raw.ravel())
    ok=(st[:,4]<500)&(low>.3); ok[0]=False
    full=(core|ok[l]).astype(np.uint8); deep=cv2.erode(full,np.ones((3,3),np.uint8))>0; a[deep&(raw>.4)]=1
    C=np.clip(f-(1-a)[...,None]*bg,0,255)
    # green light on edges, hair and sparkles: gold and white keep their colour, only the green surplus goes
    band=1-cv2.GaussianBlur(cv2.erode(full,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(13,13))).astype(np.float32),(0,0),2.2)
    lim=np.minimum(np.maximum(C[...,0],C[...,2]),.75*C[...,0]+.26*C[...,2]); g=np.minimum(C[...,1],lim)
    C[...,1]=C[...,1]*(1-band)+g*band
    dim=deep&(raw<.62); C[...,1]=np.where(dim,lim*.7,C[...,1])  # background seen through tiny gaps: a shadow, not a green spot
    return np.minimum(C,(a*255)[...,None]),a,bg

W, H, SW, SH = 720, 1280, 1088, 1280
if __name__ == '__main__':
    src, art, ss, dur = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]); still = float(sys.argv[5]) if len(sys.argv) > 5 else dur / 2
    out = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'gifts'; fps = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip()
    rate = eval(fps); fade = min(.5, dur / 6)
    enc = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SW}x{SH}', '-r', fps, '-i', '-', '-ss', str(ss), '-t', str(dur), '-i', src, '-map', '0:v', '-map', '1:a?',
        '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
        '-af', f'afade=in:d=0.08,afade=out:st={dur - fade}:d={fade},loudnorm=I=-20:TP=-3:LRA=9,aresample=44100', '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-movflags', '+faststart', str(out / f'{art}.mp4')], stdin=subprocess.PIPE)
    for i, im in enumerate(frames(src, ss, dur, W, H)):
        C, a, _ = key(im); sheet = np.zeros((SH, SW, 3), np.uint8); sheet[:, :W] = np.clip(C + .5, 0, 255).astype(np.uint8)
        sheet[:SH // 2, 728:] = cv2.resize(np.clip(a * 255 + .5, 0, 255).astype(np.uint8), (360, 640), interpolation=cv2.INTER_AREA)[..., None]
        enc.stdin.write(sheet.tobytes())
        if i == int(still * rate):
            s = np.dstack([np.clip(C / np.maximum(a, 1e-3)[..., None], 0, 255)[..., ::-1], a * 255]).astype(np.uint8); x, y, w, h = cv2.boundingRect((s[..., 3] > 12).astype(np.uint8)); s = s[y:y + h, x:x + w]
            for tag, size, q in (('s', 224, s[:int(w * 1.02)]), ('l', 720, s)):  # the list shows the upper part, large enough to recognise
                z = min(1, size / max(q.shape[:2])); cv2.imwrite(str(out / f'{art}-{tag}.webp'), cv2.resize(q, None, fx=z, fy=z, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 78])
            print('r =', round(h / w, 3))
    enc.stdin.close(); enc.wait(); print(i + 1, 'frames', (out / f'{art}.mp4').stat().st_size // 1024, 'KB')
