package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// DB talks to Supabase with the service key, through the rl_w_* functions only.
type DB struct {
	URL, Key string
	HTTP     *http.Client
}

type Live struct {
	ID        string `json:"id"`
	UserID    string `json:"user_id"`
	VideoID   string `json:"video_id"`
	RoomID    string `json:"room_id"`
	StartedMs int64  `json:"started_ms"`
}
type SyncReply struct {
	Live       []Live   `json:"live"`
	Deleted    []string `json:"deleted"`
	MaxMinutes int      `json:"max_minutes"`
	NowMs      int64    `json:"now_ms"`
}
type TickReply struct {
	Go    bool   `json:"go"`
	Why   string `json:"why"`
	LeftS *int   `json:"left_s"`
}
type Video struct {
	ID     string `json:"id"`
	UserID string `json:"user_id"`
	Bytes  int64  `json:"bytes"`
	Status string `json:"status"`
}

func (d *DB) rpc(ctx context.Context, fn string, args any, out any) error {
	b, err := json.Marshal(args)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(d.URL, "/")+"/rest/v1/rpc/app_9e1318caf6_"+fn, bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", d.Key)
	req.Header.Set("Authorization", "Bearer "+d.Key)
	req.Header.Set("Content-Type", "application/json")
	res, err := d.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return err
	}
	if res.StatusCode >= 300 {
		var e struct{ Message string }
		_ = json.Unmarshal(body, &e)
		return &RPCError{res.StatusCode, e.Message}
	}
	if out == nil || len(body) == 0 {
		return nil
	}
	return json.Unmarshal(body, out)
}

type RPCError struct {
	Status  int
	Message string
}

func (e *RPCError) Error() string { return fmt.Sprintf("database %d: %s", e.Status, e.Message) }

func (d *DB) Sync(ctx context.Context, url string) (r SyncReply, err error) {
	err = d.rpc(ctx, "rl_w_sync", map[string]any{"p_url": url}, &r)
	return
}
func (d *DB) Tick(ctx context.Context, id string) (r TickReply, err error) {
	err = d.rpc(ctx, "rl_w_tick", map[string]any{"p_id": id}, &r)
	return
}

// Video reads (patch nil) or changes a video. With user set it answers nil unless the file is his and he still has access.
func (d *DB) Video(ctx context.Context, id string, user *string, patch map[string]any) (v *Video, err error) {
	err = d.rpc(ctx, "rl_w_video", map[string]any{"p_id": id, "p_user": user, "p_patch": patch}, &v)
	return
}

// User checks a login token and gives the user id.
func (d *DB) User(ctx context.Context, token string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(d.URL, "/")+"/auth/v1/user", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("apikey", d.Key)
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := d.HTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var u struct{ ID string }
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&u) != nil || u.ID == "" {
		return "", fmt.Errorf("not signed in")
	}
	return u.ID, nil
}
