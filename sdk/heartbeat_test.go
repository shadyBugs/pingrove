package pingrove_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"reflect"
	"sync/atomic"
	"testing"

	pingrove "github.com/shadyBugs/pingrove/sdk"
)

func TestSenders(t *testing.T) {
	// Use a single receiver so each client has to match the same wire contract.
	var requests atomic.Int32
	want := map[string]any{
		"id": "api", "name": "Library", "desc": "Photo API", "provider": "docker",
		"path": "/srv/photos", "listen": ":8080", "calls": []any{"db", "cache"},
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/v1/heartbeat" || r.Header.Get("Authorization") != "Bearer contract-test" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("unexpected heartbeat envelope")
		}
		var got map[string]any
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("payload mismatch: %#v %v", got, err)
		}
		requests.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()
	t.Setenv("PINGROVE_URL", srv.URL+"/")
	t.Setenv("PINGROVE_TOKEN", "contract-test")
	t.Setenv("PINGROVE_PATH", "/srv/photos")
	t.Setenv("PINGROVE_PROVIDER", "docker")
	t.Setenv("PINGROVE_LISTEN", ":8080")
	t.Setenv("PINGROVE_NAME", "Library")
	t.Setenv("PINGROVE_DESC", "Photo API")
	t.Run("Go", func(t *testing.T) {
		if err := pingrove.Heartbeat(context.Background(), "api", "db", "cache"); err != nil {
			t.Fatal(err)
		}
	})
	if requests.Load() != 1 {
		t.Fatal("missing Go heartbeat")
	}
	if os.Getenv("PINGROVE_TEST_SDKS") != "1" {
		return
	}
	t.Run("Python", func(t *testing.T) {
		cmd := exec.Command("python3", "-B", "-c", `from pingrove import heartbeat; heartbeat("api", ["db", "cache"])`)
		cmd.Dir = "python"
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	})
	t.Run("TypeScript", func(t *testing.T) {
		cmd := exec.Command("node", "--input-type=module", "-e", `import { heartbeat } from "./pingrove.ts"; await heartbeat("api", ["db", "cache"]);`)
		cmd.Dir = "typescript"
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	})
	if requests.Load() != 3 {
		t.Fatalf("want 3 heartbeats, got %d", requests.Load())
	}
}
