// Broadcast server of "Upload & Schedule Live". Takes uploads, prepares the videos once, and publishes them into normal
// LiveKit rooms on one shared timeline. All rules live in the database (migration 064); this program only asks and obeys.
package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

type Config struct {
	PublicURL, SupabaseURL, SupabaseKey   string
	LiveKitURL, LiveKitKey, LiveKitSecret string
	DataDir, Listen                       string
	SyncEvery, TickEvery                  time.Duration
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

type Server struct {
	cfg  Config
	db   *DB
	log  *slog.Logger
	mu   sync.Mutex
	on   map[string]context.CancelFunc // running broadcasts by stream id
	jobs chan string                   // videos waiting to be prepared
	wg   sync.WaitGroup
	maxM int
	up   uploads
}

func NewServer(cfg Config, log *slog.Logger) *Server {
	return &Server{cfg: cfg, db: &DB{URL: cfg.SupabaseURL, Key: cfg.SupabaseKey, HTTP: &http.Client{Timeout: 15 * time.Second}}, log: log,
		on: map[string]context.CancelFunc{}, jobs: make(chan string, 1000), maxM: 180, up: uploads{busy: map[string]bool{}, users: map[string]cachedUser{}}}
}

func (s *Server) dir(video string) string { return filepath.Join(s.cfg.DataDir, video) }

// Run blocks until ctx ends. Broadcasts are NOT ended in the database then: the next start continues them at the right place.
func (s *Server) Run(ctx context.Context) error {
	if err := os.MkdirAll(s.cfg.DataDir, 0o750); err != nil {
		return err
	}
	s.requeue()
	s.wg.Add(1)
	go func() { defer s.wg.Done(); s.prepareLoop(ctx) }()
	hs := &http.Server{Addr: s.cfg.Listen, Handler: s.routes(), ReadHeaderTimeout: 10 * time.Second}
	errc := make(chan error, 1)
	go func() { errc <- hs.ListenAndServe() }()
	t := time.NewTicker(s.cfg.SyncEvery)
	defer t.Stop()
	for {
		s.sync(ctx)
		select {
		case <-ctx.Done():
			c, stop := context.WithTimeout(context.Background(), 5*time.Second)
			defer stop()
			_ = hs.Shutdown(c)
			s.wg.Wait()
			return nil
		case err := <-errc:
			return err
		case <-t.C:
		}
	}
}

// sync reports in, lets the database start what is due, and starts here whatever is on air but not running yet.
func (s *Server) sync(ctx context.Context) {
	r, err := s.db.Sync(ctx, s.cfg.PublicURL)
	if err != nil {
		s.log.Error("sync", "err", err)
		return
	}
	if r.MaxMinutes > 0 {
		s.mu.Lock()
		s.maxM = r.MaxMinutes
		s.mu.Unlock()
	}
	// The database clock is the shared timeline; this machine's clock may be off.
	skew := time.UnixMilli(r.NowMs).Sub(time.Now())
	busy := map[string]bool{}
	for _, l := range r.Live {
		busy[l.VideoID] = true
		s.mu.Lock()
		if _, ok := s.on[l.ID]; !ok && ctx.Err() == nil {
			c, cancel := context.WithCancel(ctx)
			s.on[l.ID] = cancel
			s.wg.Add(1)
			go func(l Live) {
				defer s.wg.Done()
				defer func() { cancel(); s.mu.Lock(); delete(s.on, l.ID); s.mu.Unlock() }()
				s.broadcast(c, l, time.UnixMilli(l.StartedMs).Add(-skew))
			}(l)
		}
		s.mu.Unlock()
	}
	for _, id := range r.Deleted {
		if reID.MatchString(id) && !busy[id] {
			_ = os.RemoveAll(s.dir(id))
		}
	}
}

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg := Config{PublicURL: env("PUBLIC_URL", ""), SupabaseURL: env("SUPABASE_URL", ""), SupabaseKey: env("SUPABASE_SERVICE_ROLE_KEY", ""),
		LiveKitURL: env("LIVEKIT_URL", ""), LiveKitKey: env("LIVEKIT_API_KEY", ""), LiveKitSecret: env("LIVEKIT_API_SECRET", ""),
		DataDir: env("DATA_DIR", "/data"), Listen: env("LISTEN", ":8080"), SyncEvery: 5 * time.Second, TickEvery: 5 * time.Second}
	for k, v := range map[string]string{"PUBLIC_URL": cfg.PublicURL, "SUPABASE_URL": cfg.SupabaseURL, "SUPABASE_SERVICE_ROLE_KEY": cfg.SupabaseKey, "LIVEKIT_URL": cfg.LiveKitURL, "LIVEKIT_API_KEY": cfg.LiveKitKey, "LIVEKIT_API_SECRET": cfg.LiveKitSecret} {
		if v == "" {
			log.Error("missing setting", "name", k)
			os.Exit(1)
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := NewServer(cfg, log).Run(ctx); err != nil {
		log.Error("stopped", "err", err)
		os.Exit(1)
	}
}
