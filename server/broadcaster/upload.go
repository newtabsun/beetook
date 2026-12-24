package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Uploads come in pieces: PUT /v1/videos/{id}?offset=N. A lost connection continues at the size GET reports, so nothing is sent twice.
const maxPiece = 16 << 20

var reID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type cachedUser struct {
	id    string
	until time.Time
}
type uploads struct {
	mu    sync.Mutex
	busy  map[string]bool
	users map[string]cachedUser
}

func answer(w http.ResponseWriter, code int, v map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, code int, msg string) { answer(w, code, map[string]any{"error": msg}) }

func (s *Server) routes() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		n := len(s.on)
		s.mu.Unlock()
		answer(w, 200, map[string]any{"ok": true, "live": n})
	})
	m.HandleFunc("GET /v1/videos/{id}", s.video(false))
	m.HandleFunc("PUT /v1/videos/{id}", s.video(true))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", "*") // every request carries the user's own login; no cookies are used
		h.Set("Access-Control-Allow-Headers", "authorization, content-type")
		h.Set("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
		h.Set("Access-Control-Max-Age", "86400")
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		m.ServeHTTP(w, r)
	})
}

func (s *Server) user(r *http.Request) string {
	tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if tok == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(tok))
	k := hex.EncodeToString(sum[:])
	s.up.mu.Lock()
	c, ok := s.up.users[k]
	if len(s.up.users) > 5000 {
		s.up.users = map[string]cachedUser{}
	}
	s.up.mu.Unlock()
	if ok && time.Now().Before(c.until) {
		return c.id
	}
	id, err := s.db.User(r.Context(), tok)
	if err != nil {
		return ""
	}
	s.up.mu.Lock()
	s.up.users[k] = cachedUser{id, time.Now().Add(time.Minute)}
	s.up.mu.Unlock()
	return id
}

func (s *Server) video(put bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !reID.MatchString(id) {
			fail(w, 400, "Unknown video")
			return
		}
		uid := s.user(r)
		if uid == "" {
			fail(w, 401, "Please sign in first")
			return
		}
		v, err := s.db.Video(r.Context(), id, &uid, nil)
		var re *RPCError
		if errors.As(err, &re) && re.Message != "" && re.Status < 500 {
			fail(w, 403, re.Message)
			return
		}
		if err != nil {
			fail(w, 503, "Try again in a moment")
			return
		}
		if v == nil {
			fail(w, 404, "Unknown video")
			return
		}
		src := filepath.Join(s.dir(id), "src")
		size := func() int64 {
			if st, err := os.Stat(src); err == nil {
				return st.Size()
			}
			return 0
		}
		if !put || v.Status != "uploading" {
			up := size()
			if v.Status != "uploading" {
				up = v.Bytes
			}
			answer(w, 200, map[string]any{"uploaded": up, "status": v.Status})
			return
		}
		s.up.mu.Lock()
		if s.up.busy[id] {
			s.up.mu.Unlock()
			answer(w, 409, map[string]any{"error": "Another upload of this video is running", "uploaded": size()})
			return
		}
		s.up.busy[id] = true
		s.up.mu.Unlock()
		defer func() { s.up.mu.Lock(); delete(s.up.busy, id); s.up.mu.Unlock() }()

		off, err := strconv.ParseInt(r.URL.Query().Get("offset"), 10, 64)
		if have := size(); err != nil || off != have {
			answer(w, 409, map[string]any{"error": "Continue at the given place", "uploaded": have})
			return
		}
		var fs syscall.Statfs_t
		if syscall.Statfs(s.cfg.DataDir, &fs) == nil && int64(fs.Bavail)*int64(fs.Bsize) < (v.Bytes-off)*2+(1<<30) {
			fail(w, 507, "The broadcast server is full")
			return
		}
		if err := os.MkdirAll(s.dir(id), 0o750); err != nil {
			fail(w, 500, "Could not save the file")
			return
		}
		f, err := os.OpenFile(src, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o640)
		if err != nil {
			fail(w, 500, "Could not save the file")
			return
		}
		_, cerr := io.Copy(f, io.LimitReader(http.MaxBytesReader(w, r.Body, maxPiece), v.Bytes-off)) // a broken piece keeps what arrived
		if err := f.Close(); err != nil {
			fail(w, 500, "Could not save the file")
			return
		}
		up := size()
		patch := map[string]any{"uploaded": up}
		if up >= v.Bytes {
			if err := os.WriteFile(filepath.Join(s.dir(id), "src.done"), nil, 0o640); err != nil {
				fail(w, 500, "Could not save the file")
				return
			}
			patch["status"], patch["progress"] = "processing", 0
		}
		if _, err := s.db.Video(r.Context(), id, nil, patch); err != nil {
			s.log.Error("video state", "id", id, "err", err)
		}
		if up >= v.Bytes {
			s.jobs <- id
		} else if cerr != nil {
			answer(w, 400, map[string]any{"error": "The connection was interrupted", "uploaded": up})
			return
		}
		answer(w, 200, map[string]any{"uploaded": up, "status": map[bool]string{true: "processing", false: "uploading"}[up >= v.Bytes]})
	}
}
