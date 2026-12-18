package catalog

import (
	"context"
	"net"
	"net/http"
	"sync"
	"time"
)

const ProbeInterval = 30 * time.Second

var client = &http.Client{
	Transport:     &http.Transport{DisableKeepAlives: true},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func probe(ctx context.Context, s Spec) bool {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if s.Check == "tcp" {
		conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", s.Target)
		if err != nil {
			return false
		}
		conn.Close()
		return true
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.Target, nil)
	if err != nil {
		return false
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

// RunProbes takes targets exclusively from local configuration.
func (c *Catalog) RunProbes(ctx context.Context) {
	c.mu.RLock()
	var targets []Spec
	for _, e := range c.items {
		if e.spec.Check == "http" || e.spec.Check == "tcp" {
			targets = append(targets, e.spec)
		}
	}
	c.mu.RUnlock()
	var wg sync.WaitGroup
	for _, s := range targets {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ticker := time.NewTicker(ProbeInterval)
			defer ticker.Stop()
			for {
				ok := probe(ctx, s)
				if ctx.Err() != nil {
					return
				}
				c.record(s.ID, ok, time.Now().UTC())
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
			}
		}()
	}
	wg.Wait()
}

func (c *Catalog) record(id string, ok bool, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := &c.items[id].live
	s.LastChecked = &now
	s.Status = "down"
	if ok {
		s.Status = "up"
		s.LastSeen = &now
	}
}
