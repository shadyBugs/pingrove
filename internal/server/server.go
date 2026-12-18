// Package server exposes Pingrove's loopback-only HTTP interface.
package server

import (
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/shadyBugs/pingrove/internal/catalog"
)

//go:embed static/*
var assets embed.FS

// Decode accepts a single JSON document with only known keys.
func Decode(r io.Reader, dst any) error {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("expected a single JSON value")
	}
	return nil
}

func New(c *catalog.Catalog, token string, demo bool) http.Handler {
	mux := http.NewServeMux()
	for file, contentType := range map[string]string{
		"index.html": "text/html; charset=utf-8",
		"app.css":    "text/css; charset=utf-8",
		"app.js":     "text/javascript; charset=utf-8",
	} {
		data, err := assets.ReadFile("static/" + file)
		if err != nil {
			panic(err)
		}
		path := "/" + file
		if file == "index.html" {
			path = "/{$}"
		}
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", contentType)
			w.Write(data)
		})
	}
	mux.HandleFunc("GET /api/v1/map", func(w http.ResponseWriter, r *http.Request) {
		now := time.Now().UTC()
		var view catalog.Snapshot
		if demo {
			view = sample(now)
		} else {
			view = c.Map(now)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(view)
	})
	mux.HandleFunc("POST /api/v1/heartbeat", func(w http.ResponseWriter, r *http.Request) {
		if demo || token == "" {
			http.Error(w, "writes disabled", http.StatusForbidden)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var report catalog.Report
		if err := Decode(http.MaxBytesReader(w, r.Body, 32<<10), &report); err != nil {
			http.Error(w, "invalid heartbeat JSON", http.StatusBadRequest)
			return
		}
		if err := c.Heartbeat(report, time.Now().UTC()); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = strings.Trim(r.Host, "[]")
		}
		if host != "localhost" && !net.ParseIP(host).IsLoopback() {
			http.Error(w, "loopback Host required", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		mux.ServeHTTP(w, r)
	})
}
