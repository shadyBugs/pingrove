package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/shadyBugs/pingrove/internal/catalog"
	pingrove "github.com/shadyBugs/pingrove/sdk"
)

func request(h http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "http://127.0.0.1"+path, strings.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestWriteBoundaries(t *testing.T) {
	c, _ := catalog.New(nil)
	const valid = `{"id":"api","calls":["db"]}`
	for _, tc := range []struct {
		demo                 bool
		server, writer, body string
		code                 int
	}{
		{true, "key", "key", valid, 403},
		{false, "", "", valid, 403},
		{false, "key", "wrong", valid, 401},
		{false, "key", "key", `{"id":"db","target":"http://localhost"}`, 400},
		{false, "key", "key", valid + valid, 400},
		{false, "key", "key", valid + strings.Repeat(" ", 32768), 400},
		{false, "key", "key", valid, 204},
	} {
		w := request(New(c, tc.server, tc.demo), "POST", "/api/v1/heartbeat", tc.writer, tc.body)
		if w.Code != tc.code {
			t.Errorf("want %d got %d", tc.code, w.Code)
		}
	}
	h := New(c, "", false)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "http://remote.example/api/v1/map", nil))
	if w.Code != 403 {
		t.Fatal("non-loopback Host accepted")
	}
}

func TestGoSenderAndMap(t *testing.T) {
	c, _ := catalog.New(nil)
	ts := httptest.NewServer(New(c, "local-test", false))
	defer ts.Close()
	t.Setenv("PINGROVE_URL", ts.URL)
	t.Setenv("PINGROVE_TOKEN", "local-test")
	t.Setenv("PINGROVE_PATH", "/opt/demo")
	t.Setenv("PINGROVE_PROVIDER", "native")
	for _, key := range []string{"PINGROVE_NAME", "PINGROVE_DESC", "PINGROVE_LISTEN"} {
		t.Setenv(key, "")
	}
	if err := pingrove.Heartbeat(context.Background(), "api", "db", "db"); err != nil {
		t.Fatal(err)
	}
	r, err := http.Get(ts.URL + "/api/v1/map")
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	var snap catalog.Snapshot
	if err := json.NewDecoder(r.Body).Decode(&snap); err != nil {
		t.Fatal(err)
	}
	if len(snap.Services) != 2 || snap.Services[0].Path != "/opt/demo" || snap.Services[1].Status != "unknown" || len(snap.Edges) != 1 || snap.Edges[0].Source != "reported" {
		t.Fatalf("bad map: %+v", snap)
	}
}

func TestDemoAndAssets(t *testing.T) {
	c, _ := catalog.New(nil)
	h := New(c, "", true)
	for _, path := range []string{"/", "/app.js", "/app.css", "/api/v1/map"} {
		w := request(h, "GET", path, "", "")
		if w.Code != 200 || w.Body.Len() == 0 || w.Header().Get("Content-Security-Policy") == "" {
			t.Fatalf("missing %s", path)
		}
		if path == "/api/v1/map" {
			var s catalog.Snapshot
			if json.Unmarshal(w.Body.Bytes(), &s) != nil || !s.Demo || len(s.Edges) == 0 {
				t.Fatalf("demo %v", s)
			}
		}
	}
}
