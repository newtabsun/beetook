package main

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// file is one track on disk: frame n is read directly from its place.
type file struct {
	f  *os.File
	at []uint64
}

func openFile(data, idx string) (*file, error) {
	at, err := readIndex(idx)
	if err != nil {
		return nil, err
	}
	f, err := os.Open(data)
	return &file{f, at}, err
}
func (t *file) frame(n int64) ([]byte, error) {
	b := make([]byte, t.at[n+1]-t.at[n])
	_, err := t.f.ReadAt(b, int64(t.at[n]))
	return b, err
}

type Media struct {
	Seconds int64
	Video   []*file
	Audio   *file
}

func openMedia(dir string) (*Media, error) {
	b, err := os.ReadFile(filepath.Join(dir, "media.json"))
	if err != nil {
		return nil, err
	}
	var j struct{ Seconds int64 }
	if err := json.Unmarshal(b, &j); err != nil {
		return nil, err
	}
	m := &Media{Seconds: j.Seconds}
	for _, l := range layers {
		f, err := openFile(filepath.Join(dir, l.Name+".h264"), filepath.Join(dir, l.Name+".idx"))
		if err != nil {
			m.Close()
			return nil, err
		}
		m.Video = append(m.Video, f)
	}
	m.Audio, err = openFile(filepath.Join(dir, "a.bin"), filepath.Join(dir, "a.idx"))
	if err != nil {
		m.Close()
		return nil, err
	}
	return m, nil
}
func (m *Media) Close() {
	for _, f := range append(m.Video, m.Audio) {
		if f != nil && f.f != nil {
			_ = f.f.Close()
		}
	}
}

// broadcast keeps one live on air until the database says stop (owner, administrator, daily limit) or this program ends.
func (s *Server) broadcast(ctx context.Context, l Live, start time.Time) {
	log := s.log.With("stream", l.ID, "room", l.RoomID)
	media, err := openMedia(s.dir(l.VideoID))
	if err != nil {
		log.Error("video missing", "err", err)
		_, _ = s.db.Video(ctx, l.VideoID, nil, map[string]any{"status": "failed", "error": "The video file is missing"}) // the next check ends the live
	} else {
		defer media.Close()
	}
	play, stop := context.WithCancel(ctx)
	defer stop()
	var wg sync.WaitGroup
	if media != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for play.Err() == nil {
				if err := s.publish(play, l, media, start); err != nil && play.Err() == nil {
					log.Warn("connection", "err", err)
				}
				sleep(play, 2*time.Second)
			}
		}()
	}
	log.Info("on air", "since", start.String())
	lastOK := time.Now()
	for {
		r, err := s.db.Tick(ctx, l.ID)
		switch {
		case ctx.Err() != nil: // restart: stay "live" in the database, the next start continues
			wg.Wait()
			return
		case err == nil && !r.Go:
			log.Info("off air", "why", r.Why)
			s.endRoom(l.RoomID)
			stop()
			wg.Wait()
			return
		case err == nil:
			lastOK = time.Now()
		case time.Since(lastOK) > 5*time.Minute: // no database for long: never broadcast without control
			log.Error("database gone", "err", err)
			stop()
			wg.Wait()
			return
		}
		if !sleep(ctx, s.cfg.TickEvery) {
			wg.Wait()
			return
		}
	}
}

// endRoom sends every viewer to the normal "Live ended" screen.
func (s *Server) endRoom(room string) {
	c, stop := context.WithTimeout(context.Background(), 8*time.Second)
	defer stop()
	rs := lksdk.NewRoomServiceClient(strings.Replace(s.cfg.LiveKitURL, "ws", "http", 1), s.cfg.LiveKitKey, s.cfg.LiveKitSecret)
	topic := "live_ended"
	_, _ = rs.SendData(c, &livekit.SendDataRequest{Room: room, Data: []byte("{}"), Kind: livekit.DataPacket_RELIABLE, Topic: &topic})
	time.Sleep(400 * time.Millisecond)
	_, _ = rs.DeleteRoom(c, &livekit.DeleteRoomRequest{Room: room})
}

// publish joins the room as the owner of the live and sends picture and sound until the connection or ctx ends.
func (s *Server) publish(ctx context.Context, l Live, m *Media, start time.Time) error {
	gone := make(chan struct{})
	var once sync.Once
	room, err := lksdk.ConnectToRoom(s.cfg.LiveKitURL, lksdk.ConnectInfo{APIKey: s.cfg.LiveKitKey, APISecret: s.cfg.LiveKitSecret, RoomName: l.RoomID,
		ParticipantIdentity: l.UserID, ParticipantMetadata: `{"role":"host","recorded":true}`},
		&lksdk.RoomCallback{OnDisconnected: func() { once.Do(func() { close(gone) }) }}, lksdk.WithAutoSubscribe(false))
	if err != nil {
		return err
	}
	defer room.Disconnect()

	// Largest first here, smallest first for LiveKit.
	video := make([]*lksdk.LocalTrack, len(layers))
	quality := []livekit.VideoQuality{livekit.VideoQuality_HIGH, livekit.VideoQuality_MEDIUM, livekit.VideoQuality_LOW}
	pub := make([]*lksdk.LocalTrack, 0, len(layers))
	for i := len(layers) - 1; i >= 0; i-- {
		t, err := lksdk.NewLocalTrack(webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeH264, ClockRate: 90000, SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f"},
			lksdk.WithSimulcast("bee-"+l.ID, &livekit.VideoLayer{Quality: quality[i], Width: uint32(layers[i].W), Height: uint32(layers[i].H), Bitrate: uint32(layers[i].Kbps * 1000)}))
		if err != nil {
			return err
		}
		video[i] = t
		pub = append(pub, t)
	}
	audio, err := lksdk.NewLocalTrack(webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeOpus, ClockRate: 48000, Channels: 2})
	if err != nil {
		return err
	}
	if _, err := room.LocalParticipant.PublishTrack(audio, &lksdk.TrackPublicationOptions{Name: "microphone", Source: livekit.TrackSource_MICROPHONE, Stereo: true}); err != nil {
		return err
	}
	if _, err := room.LocalParticipant.PublishSimulcastTrack(pub, &lksdk.TrackPublicationOptions{Name: "camera", Source: livekit.TrackSource_CAMERA, VideoWidth: layers[0].W, VideoHeight: layers[0].H}); err != nil {
		return err
	}

	c, stop := context.WithCancel(ctx)
	defer stop()
	go func() {
		select {
		case <-gone:
			stop()
		case <-c.Done():
		}
	}()
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		clock(c, start, aps, func(n int64) error { return send(audio, m.Audio, n, m.Seconds*aps, 48000/aps, time.Second/aps) }, false, s.log.Error)
	}()
	clock(c, start, fps, func(n int64) error {
		for i, t := range video {
			if err := send(t, m.Video[i], n, m.Seconds*fps, 90000/fps, time.Second/fps); err != nil {
				return err
			}
		}
		return nil
	}, true, s.log.Error)
	wg.Wait()
	return nil
}

var tsBase = rand.Uint32()>>2 + 1

// send writes frame n of the endless timeline. The file repeats, the time stamps simply go on: no viewer can see the loop.
func send(t *lksdk.LocalTrack, f *file, n, total, ticks int64, d time.Duration) error {
	b, err := f.frame(n % total)
	if err != nil {
		return err
	}
	return t.WriteSample(media.Sample{Data: b, Duration: d, PacketTimestamp: max(1, tsBase+uint32(uint64(n)*uint64(ticks)))}, nil)
}

// clock calls f(n) for every frame at start + n/rate. The place depends on the time alone: a viewer who joins late, a new
// connection or a restarted server are always at the same moment as everybody else.
func clock(ctx context.Context, start time.Time, rate int64, f func(int64) error, key bool, log func(string, ...any)) {
	due := func(n int64) time.Time { return start.Add(time.Duration(n) * time.Second / time.Duration(rate)) }
	next := func() int64 {
		n := int64(time.Since(start).Seconds()*float64(rate)) + 1
		if key { // pictures can only be entered at a full second
			n = (n + rate - 1) / rate * rate
		}
		return max(0, n)
	}
	n, errs := next(), 0
	for sleep(ctx, time.Until(due(n))) {
		if time.Since(due(n)) > time.Second { // the machine was stopped for a moment: go on at the present, never play late
			n = next()
			continue
		}
		if err := f(n); err != nil {
			if errs++; errs%500 == 1 {
				log("write", "err", err)
			}
		}
		n++
	}
}
