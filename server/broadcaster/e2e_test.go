package main

// The whole way against a real LiveKit server (LIVEKIT_TEST_URL) and a stand-in for Supabase: upload in pieces, prepare, go on
// air, two viewers who join at different times, loop, restart, stop. Frames are recognised by their content, so "the same
// moment" is checked frame by frame.
import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/rtp/codecs"
	"github.com/pion/webrtc/v4"
)

const vid, owner, strm, roomID = "aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002", "cccccccc-0000-4000-8000-000000000003", "dddddddd-0000-4000-8000-000000000004"

type fake struct {
	sync.Mutex
	size    int64
	status  string
	errText string
	live    bool
	stop    bool
	started time.Time
	ticks   int
}

func (f *fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.Lock()
	defer f.Unlock()
	j := func(v any) { _ = json.NewEncoder(w).Encode(v) }
	if strings.HasSuffix(r.URL.Path, "/auth/v1/user") {
		if r.Header.Get("Authorization") == "Bearer good" {
			j(map[string]string{"id": owner})
		} else {
			w.WriteHeader(401)
		}
		return
	}
	if r.Header.Get("Authorization") != "Bearer service" {
		w.WriteHeader(403)
		return
	}
	var a map[string]any
	_ = json.NewDecoder(r.Body).Decode(&a)
	switch {
	case strings.HasSuffix(r.URL.Path, "rl_w_sync"):
		l := []any{}
		if f.live {
			l = append(l, map[string]any{"id": strm, "user_id": owner, "video_id": vid, "room_id": roomID, "started_ms": f.started.UnixMilli()})
		}
		j(map[string]any{"live": l, "deleted": []string{}, "max_minutes": 5, "now_ms": time.Now().UnixMilli()})
	case strings.HasSuffix(r.URL.Path, "rl_w_tick"):
		f.ticks++
		if f.stop {
			f.live = false
			j(map[string]any{"go": false, "why": "Stopped by the owner"})
			return
		}
		j(map[string]any{"go": true, "left_s": nil})
	case strings.HasSuffix(r.URL.Path, "rl_w_video"):
		if p, ok := a["p_patch"].(map[string]any); ok {
			if s, ok := p["status"].(string); ok {
				f.status = s
			}
			if s, ok := p["error"].(string); ok {
				f.errText = s
			}
		}
		j(map[string]any{"id": vid, "user_id": owner, "bytes": f.size, "status": f.status})
	}
}

func run(t *testing.T, cmd string, a ...string) {
	t.Helper()
	if b, err := exec.Command(cmd, a...).CombinedOutput(); err != nil {
		t.Fatalf("%s: %v %s", cmd, err, b)
	}
}

func hash(au []byte) [32]byte { // picture data only: parameter sets and delimiters may be moved on the way
	h := sha256.New()
	for _, n := range bytes.Split(au, []byte{0, 0, 1}) {
		n = bytes.TrimRight(n, "\x00")
		if len(n) > 0 && (n[0]&31 == 1 || n[0]&31 == 5) {
			h.Write(n)
		}
	}
	return [32]byte(h.Sum(nil))
}

type seen struct {
	at    time.Time
	frame int64
	ts    uint32
}
type viewer struct {
	sync.Mutex
	room  *lksdk.Room
	v     []seen
	audio []time.Time
	gone  chan struct{}
	odd   int
}

func watch(t *testing.T, url, name string, known map[[32]byte]int64) *viewer {
	t.Helper()
	w := &viewer{gone: make(chan struct{})}
	var once sync.Once
	cb := &lksdk.RoomCallback{OnDisconnected: func() { once.Do(func() { close(w.gone) }) }}
	cb.OnTrackSubscribed = func(tr *webrtc.TrackRemote, _ *lksdk.RemoteTrackPublication, _ *lksdk.RemoteParticipant) {
		var dep codecs.H264Packet
		var au []byte
		var last uint32
		for {
			p, _, err := tr.ReadRTP()
			if err != nil {
				return
			}
			if tr.Kind() == webrtc.RTPCodecTypeAudio {
				w.Lock()
				w.audio = append(w.audio, time.Now())
				w.Unlock()
				continue
			}
			if p.Timestamp != last {
				au = nil
				last = p.Timestamp
			}
			b, err := dep.Unmarshal(p.Payload)
			if err != nil {
				continue
			}
			au = append(au, b...)
			if p.Marker {
				w.Lock()
				if n, ok := known[hash(au)]; ok {
					w.v = append(w.v, seen{time.Now(), n, p.Timestamp})
				} else {
					w.odd++
				}
				w.Unlock()
			}
		}
	}
	r, err := lksdk.ConnectToRoom(url, lksdk.ConnectInfo{APIKey: "devkey", APISecret: "secret", RoomName: roomID, ParticipantIdentity: name}, cb)
	if err != nil {
		t.Fatal(err)
	}
	w.room = r
	return w
}

func TestBroadcast(t *testing.T) {
	url := os.Getenv("LIVEKIT_TEST_URL")
	if url == "" {
		t.Skip("LIVEKIT_TEST_URL not set")
	}
	tmp := t.TempDir()
	clip := filepath.Join(tmp, "clip.mp4")
	run(t, "ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=7.4", "-f", "lavfi", "-i", "sine=f=440:r=44100:d=7.4", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", clip)
	data, _ := os.ReadFile(clip)
	f := &fake{size: int64(len(data)), status: "uploading"}
	sb := httptest.NewServer(f)
	defer sb.Close()
	cfg := Config{PublicURL: "http://x", SupabaseURL: sb.URL, SupabaseKey: "service", LiveKitURL: url, LiveKitKey: "devkey", LiveKitSecret: "secret", DataDir: filepath.Join(tmp, "data"), Listen: "127.0.0.1:18080", SyncEvery: 500 * time.Millisecond, TickEvery: time.Second}
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	begin := func() (func(), chan struct{}) {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() { defer close(done); _ = NewServer(cfg, log).Run(ctx) }()
		return cancel, done
	}
	cancel, done := begin()
	time.Sleep(500 * time.Millisecond)

	// ---- upload ----
	put := func(tok string, off int, b []byte) (int, map[string]any) {
		rq, _ := http.NewRequest("PUT", fmt.Sprintf("http://127.0.0.1:18080/v1/videos/%s?offset=%d", vid, off), bytes.NewReader(b))
		rq.Header.Set("Authorization", "Bearer "+tok)
		rs, err := http.DefaultClient.Do(rq)
		if err != nil {
			t.Fatal(err)
		}
		defer rs.Body.Close()
		var m map[string]any
		x, _ := io.ReadAll(rs.Body)
		_ = json.Unmarshal(x, &m)
		return rs.StatusCode, m
	}
	if c, _ := put("bad", 0, data[:10]); c != 401 {
		t.Fatal("a stranger may upload", c)
	}
	half := len(data) / 2
	if c, m := put("good", 0, data[:half]); c != 200 || int(m["uploaded"].(float64)) != half {
		t.Fatal("first piece", c, m)
	}
	if c, m := put("good", 0, data[:half]); c != 409 || int(m["uploaded"].(float64)) != half {
		t.Fatal("a repeated piece must be refused with the right place", c, m)
	}
	if c, m := put("good", half, data[half:]); c != 200 || m["status"] != "processing" {
		t.Fatal("last piece", c, m)
	}
	for i := 0; ; i++ {
		f.Lock()
		st, e := f.status, f.errText
		f.Unlock()
		if st == "ready" {
			break
		}
		if st == "failed" || i > 240 {
			t.Fatal("prepare", st, e)
		}
		time.Sleep(250 * time.Millisecond)
	}
	m, err := openMedia(filepath.Join(cfg.DataDir, vid))
	if err != nil {
		t.Fatal(err)
	}
	if m.Seconds != 7 {
		t.Fatal("seconds", m.Seconds)
	}
	total := m.Seconds * fps
	known := map[[32]byte]int64{}
	for _, v := range m.Video {
		for n := int64(0); n < total; n++ {
			b, err := v.frame(n)
			if err != nil {
				t.Fatal(err)
			}
			if n%fps == 0 && !bytes.Contains(b, []byte{0, 0, 1, 0x65}) {
				t.Fatal("second does not start with a key frame", n)
			}
			known[hash(b)] = n
		}
	}

	// ---- on air ----
	f.Lock()
	f.started, f.live = time.Now(), true
	start := f.started
	f.Unlock()
	time.Sleep(3 * time.Second)
	a := watch(t, url, "viewer-a", known)
	time.Sleep(6 * time.Second)
	b := watch(t, url, "viewer-b", known)
	time.Sleep(12 * time.Second)

	// how far a viewer is behind the timeline, in ms, for every frame he got
	lag := func(s seen) int64 {
		pos := int64(s.at.Sub(start)) * fps / int64(time.Second)
		d := (pos - s.frame%total) % total
		if d < 0 {
			d += total
		}
		if d > total/2 {
			d -= total
		}
		return d * 1000 / fps
	}
	check := func(name string, w *viewer, from time.Time) {
		w.Lock()
		defer w.Unlock()
		var worst, gap int64
		loops, count := 0, 0
		var prev *seen
		for i := range w.v {
			s := w.v[i]
			if s.at.Before(from) {
				continue
			}
			count++
			worst = max(worst, lag(s), -lag(s))
			if prev != nil {
				gap = max(gap, s.at.Sub(prev.at).Milliseconds())
				if s.frame < prev.frame {
					loops++
				}
			}
			prev = &w.v[i]
		}
		var ag int64
		for i := 1; i < len(w.audio); i++ {
			if w.audio[i-1].After(from) {
				ag = max(ag, w.audio[i].Sub(w.audio[i-1]).Milliseconds())
			}
		}
		t.Logf("%s: %d frames, farthest from the timeline %d ms, longest picture gap %d ms, sound gap %d ms, loops %d, unknown %d", name, count, worst, gap, ag, loops, w.odd)
		if count < 100 || worst > 400 || gap > 400 || ag > 300 {
			t.Errorf("%s is not in step", name)
		}
		if loops == 0 {
			t.Errorf("%s saw no loop", name)
		}
	}
	from := time.Now().Add(-10 * time.Second)
	check("viewer A (joined at 3 s)", a, from)
	check("viewer B (joined at 9 s)", b, from)

	// ---- restart ----
	cancel()
	<-done
	time.Sleep(2 * time.Second)
	cancel, done = begin()
	defer func() { cancel(); <-done }()
	time.Sleep(14 * time.Second)
	check("viewer A after a restart", a, time.Now().Add(-9*time.Second))

	// ---- stop ----
	f.Lock()
	f.stop = true
	f.Unlock()
	select {
	case <-a.gone:
	case <-time.After(10 * time.Second):
		t.Error("viewers were not sent away after the stop")
	}
	b.room.Disconnect()
}

func TestRefusesPlaylists(t *testing.T) {
	d := t.TempDir()
	_ = os.WriteFile(filepath.Join(d, "src"), []byte("#EXTM3U\n#EXTINF:10,\nhttp://127.0.0.1:1/x.ts\n#EXT-X-ENDLIST\n"), 0o600)
	_, err := prepare(context.Background(), d, 5, func(int) {})
	if _, ok := err.(userError); !ok {
		t.Fatal("a playlist was opened", err)
	}
}

func TestNoSound(t *testing.T) {
	d := t.TempDir()
	run(t, "ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=6.5", "-pix_fmt", "yuv420p", "-f", "mp4", filepath.Join(d, "src"))
	if s, err := prepare(context.Background(), d, 5, func(int) {}); err != nil || s != 6 {
		t.Fatal(s, err)
	}
}
