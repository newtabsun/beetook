package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// A video is prepared once, before it can go live: three H.264 pictures (the same sizes our phones send) and Opus sound with even
// loudness. Broadcasting then only copies ready frames, so one small server can run many lives. Every second starts with a
// key frame: a late viewer has a picture at once, and the last second joins the first one without a seam.
const (
	fps    = 24
	aps    = 50 // Opus packets per second (20 ms)
	minSec = 5
)

type layer struct {
	W, H, Kbps int
	Name       string
}

var layers = []layer{{540, 960, 1100, "v0"}, {360, 640, 400, "v1"}, {180, 320, 140, "v2"}}

// Only these containers are opened, from local files only (a playlist inside an upload could make ffmpeg fetch other addresses).
var safeInput = []string{"-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"}

type userError string // shown to the user as it is

func (e userError) Error() string { return string(e) }

type probe struct {
	Streams []struct {
		CodecType string `json:"codec_type"`
		Duration  string `json:"duration"`
	} `json:"streams"`
	Format struct {
		Duration string `json:"duration"`
	} `json:"format"`
}

func prepare(ctx context.Context, dir string, maxMinutes int, progress func(int)) (int, error) {
	src := filepath.Join(dir, "src")
	out, err := exec.CommandContext(ctx, "ffprobe", append(append([]string{"-v", "error"}, safeInput...), "-show_entries", "format=duration:stream=codec_type,duration", "-of", "json", src)...).Output()
	var p probe
	if err != nil || json.Unmarshal(out, &p) != nil {
		if ctx.Err() != nil {
			return 0, ctx.Err()
		}
		return 0, userError("This file is not a video we can read")
	}
	dur, _ := strconv.ParseFloat(p.Format.Duration, 64)
	hasV, hasA := false, false
	for _, st := range p.Streams {
		hasV = hasV || st.CodecType == "video"
		hasA = hasA || st.CodecType == "audio"
	}
	if !hasV {
		return 0, userError("There is no picture in this file")
	}
	if dur < minSec+1 {
		return 0, userError(fmt.Sprintf("The video is too short (at least %d seconds)", minSec+1))
	}
	if dur > float64(maxMinutes*60)+1 {
		return 0, userError(fmt.Sprintf("The video is too long (max %d minutes)", maxMinutes))
	}

	// A wide video is shown whole, on a soft blurred copy of itself: a phone screen would otherwise cut off its sides.
	graph := "[0:v:0]fps=24,setpts=PTS-STARTPTS,split[a][b];" +
		"[a]scale=136:240:force_original_aspect_ratio=increase,crop=136:240,boxblur=8:2,scale=540:960,eq=brightness=-0.12[bg];" +
		"[b]scale=540:960:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];" +
		"[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p,split=3[v0][s1][s2];[s1]scale=360:640[v1];[s2]scale=180:320[v2];"
	args := append([]string{"-y", "-nostdin", "-v", "error", "-progress", "pipe:1"}, safeInput...)
	args = append(args, "-i", src)
	if hasA {
		graph += "[0:a:0]"
	} else {
		args = append(args, "-f", "lavfi", "-protocol_whitelist", "file", "-i", "anullsrc=r=48000:cl=stereo")
		graph += "[1:a:0]"
	}
	graph += "aresample=48000:async=1:first_pts=0,"
	if hasA {
		graph += "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,"
	}
	graph += "aformat=channel_layouts=stereo,apad[au]"
	args = append(args, "-filter_complex", graph)
	limit := strconv.FormatFloat(dur, 'f', 3, 64)
	for i, l := range layers {
		b := strconv.Itoa(l.Kbps)
		args = append(args, "-map", fmt.Sprintf("[v%d]", i), "-t", limit, "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "baseline", "-level", "3.1",
			"-b:v", b+"k", "-maxrate", b+"k", "-bufsize", b+"k", "-g", "24", "-keyint_min", "24", "-sc_threshold", "0", "-bf", "0",
			"-x264-params", "repeat-headers=1:aud=1", "-f", "h264", filepath.Join(dir, l.Name+".h264"))
	}
	args = append(args, "-map", "[au]", "-t", limit, "-c:a", "libopus", "-b:a", "64k", "-frame_duration", "20", "-application", "audio", "-f", "ogg", filepath.Join(dir, "a.ogg"))
	cmd := exec.CommandContext(ctx, "nice", append([]string{"-n", "15", "ffmpeg"}, args...)...) // running lives go first
	var errs bytes.Buffer
	cmd.Stderr = &errs
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return 0, err
	}
	if err := cmd.Start(); err != nil {
		return 0, err
	}
	last := time.Now()
	for sc := bufio.NewScanner(pipe); sc.Scan(); {
		if v, ok := strings.CutPrefix(sc.Text(), "out_time_us="); ok && time.Since(last) > 3*time.Second {
			if us, err := strconv.ParseFloat(v, 64); err == nil {
				last = time.Now()
				progress(min(98, int(us/1e4/dur)))
			}
		}
	}
	if err := cmd.Wait(); err != nil {
		if ctx.Err() != nil {
			return 0, ctx.Err()
		}
		return 0, fmt.Errorf("ffmpeg: %w: %s", err, lastLine(errs.String()))
	}

	sec := int(dur)
	for _, l := range layers {
		n, err := indexH264(filepath.Join(dir, l.Name+".h264"), filepath.Join(dir, l.Name+".idx"))
		if err != nil {
			return 0, err
		}
		sec = min(sec, n/fps)
	}
	n, err := indexOgg(filepath.Join(dir, "a.ogg"), filepath.Join(dir, "a.bin"), filepath.Join(dir, "a.idx"))
	if err != nil {
		return 0, err
	}
	if sec = min(sec, n/aps); sec < minSec { // whole seconds only: picture and sound then end at exactly the same moment
		return 0, userError("The video is too short")
	}
	b, _ := json.Marshal(map[string]int{"seconds": sec})
	if err := os.WriteFile(filepath.Join(dir, "media.json"), b, 0o640); err != nil {
		return 0, err
	}
	_ = os.Remove(filepath.Join(dir, "a.ogg"))
	_ = os.Remove(src) // the original is not needed any more
	return sec, nil
}

func lastLine(s string) string {
	l := strings.Split(strings.TrimSpace(s), "\n")
	return l[len(l)-1]
}

// The index of a file is the list of places where its frames begin, plus the end.
func writeIndex(path string, at []uint64) error {
	b := make([]byte, 8*len(at))
	for i, v := range at {
		binary.LittleEndian.PutUint64(b[8*i:], v)
	}
	return os.WriteFile(path, b, 0o640)
}
func readIndex(path string) ([]uint64, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	at := make([]uint64, len(b)/8)
	for i := range at {
		at[i] = binary.LittleEndian.Uint64(b[8*i:])
	}
	return at, nil
}

// indexH264 finds every frame: x264 was told to start each one with an access unit delimiter.
func indexH264(path, idx string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	mark := []byte{0, 0, 0, 1, 9}
	var at []uint64
	buf := make([]byte, 0, 1<<20+8)
	var base uint64
	for {
		n, err := f.Read(buf[len(buf) : cap(buf)-4])
		buf = buf[:len(buf)+n]
		for p := 0; ; {
			i := bytes.Index(buf[p:], mark)
			if i < 0 {
				break
			}
			at = append(at, base+uint64(p+i))
			p += i + len(mark)
		}
		keep := min(len(buf), len(mark)-1)
		base += uint64(len(buf) - keep)
		copy(buf, buf[len(buf)-keep:])
		buf = buf[:keep]
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return 0, err
		}
	}
	st, err := f.Stat()
	if err != nil {
		return 0, err
	}
	if len(at) == 0 || at[0] != 0 {
		return 0, errors.New("no frames in " + path)
	}
	return len(at), writeIndex(idx, append(at, uint64(st.Size())))
}

// indexOgg copies the Opus packets out of the Ogg file (without its two header packets).
func indexOgg(path, bin, idx string) (int, error) {
	in, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer in.Close()
	of, err := os.Create(bin)
	if err != nil {
		return 0, err
	}
	defer of.Close()
	r, w := bufio.NewReaderSize(in, 1<<16), bufio.NewWriterSize(of, 1<<16)
	at := []uint64{0}
	var pkt []byte
	head := 2
	h := make([]byte, 27)
	for {
		if _, err := io.ReadFull(r, h); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return 0, err
		}
		if string(h[:4]) != "OggS" {
			return 0, errors.New("bad ogg page")
		}
		seg := make([]byte, h[26])
		if _, err := io.ReadFull(r, seg); err != nil {
			return 0, err
		}
		for _, l := range seg {
			b := make([]byte, l)
			if _, err := io.ReadFull(r, b); err != nil {
				return 0, err
			}
			pkt = append(pkt, b...)
			if l < 255 { // the packet is complete
				if head > 0 {
					head--
				} else {
					if _, err := w.Write(pkt); err != nil {
						return 0, err
					}
					at = append(at, at[len(at)-1]+uint64(len(pkt)))
				}
				pkt = pkt[:0]
			}
		}
	}
	if err := w.Flush(); err != nil {
		return 0, err
	}
	return len(at) - 1, writeIndex(idx, at)
}

// ---- the queue: one video at a time ----

// requeue finds videos whose preparation was interrupted by a restart.
func (s *Server) requeue() {
	l, _ := filepath.Glob(filepath.Join(s.cfg.DataDir, "*", "src.done"))
	for _, p := range l {
		d := filepath.Dir(p)
		if _, err := os.Stat(filepath.Join(d, "media.json")); err != nil && reID.MatchString(filepath.Base(d)) {
			s.jobs <- filepath.Base(d)
		}
	}
}

func (s *Server) prepareLoop(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case id := <-s.jobs:
			s.mu.Lock()
			m := s.maxM
			s.mu.Unlock()
			t := time.Now()
			sec, err := prepare(ctx, s.dir(id), m, func(p int) { _, _ = s.db.Video(ctx, id, nil, map[string]any{"progress": p}) })
			if ctx.Err() != nil {
				return // continued after the restart
			}
			patch := map[string]any{"status": "ready", "progress": 100, "seconds": sec, "error": nil}
			if err != nil {
				s.log.Error("prepare", "video", id, "err", err)
				msg := "The video could not be prepared"
				var ue userError
				if errors.As(err, &ue) {
					msg = string(ue)
				}
				patch = map[string]any{"status": "failed", "error": msg}
				_ = os.RemoveAll(s.dir(id))
			} else {
				s.log.Info("prepared", "video", id, "seconds", sec, "took", time.Since(t).String())
			}
			for i := 0; i < 20 && ctx.Err() == nil; i++ {
				if _, err := s.db.Video(ctx, id, nil, patch); err == nil {
					break
				}
				sleep(ctx, 5*time.Second)
			}
		}
	}
}

func sleep(ctx context.Context, d time.Duration) bool {
	if d <= 0 {
		return ctx.Err() == nil
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}
