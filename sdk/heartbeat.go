// Package pingrove sends a service heartbeat and its current direct dependencies.
// It starts no background workers. Invoke Heartbeat from the application's own clock.
package pingrove

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"
)

var client = &http.Client{
	Timeout:       3 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Heartbeat sends the complete set of directly called service IDs for id.
func Heartbeat(ctx context.Context, id string, calls ...string) error {
	token := os.Getenv("PINGROVE_TOKEN")
	if token == "" {
		return errors.New("PINGROVE_TOKEN is required")
	}
	base := strings.TrimRight(os.Getenv("PINGROVE_URL"), "/")
	if base == "" {
		base = "http://127.0.0.1:7464"
	}
	if calls == nil {
		calls = []string{}
	}
	body, err := json.Marshal(map[string]any{
		"id": id, "calls": calls, "name": os.Getenv("PINGROVE_NAME"),
		"desc": os.Getenv("PINGROVE_DESC"), "provider": os.Getenv("PINGROVE_PROVIDER"),
		"path": os.Getenv("PINGROVE_PATH"), "listen": os.Getenv("PINGROVE_LISTEN"),
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/api/v1/heartbeat", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		return fmt.Errorf("pingrove: HTTP %d", resp.StatusCode)
	}
	return nil
}
