// Package catalog merges operator configuration and the latest heartbeat per ID.
package catalog

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const TTL = 90 * time.Second

var validID = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{0,62}$`)

type Node struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Desc     string `json:"desc"`
	Provider string `json:"provider"`
	Path     string `json:"path"`
	Listen   string `json:"listen"`
}

// Spec is trusted local input. Only a Spec may schedule a probe.
type Spec struct {
	Node
	Calls  []string `json:"calls"`
	Check  string   `json:"check"`
	Target string   `json:"target"`
}

type Report struct {
	Node
	Calls []string `json:"calls"`
}

type Service struct {
	Node
	Check       string     `json:"check"`
	Status      string     `json:"status"`
	LastSeen    *time.Time `json:"lastSeen"`
	LastChecked *time.Time `json:"lastChecked"`
}

type Edge struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Source string `json:"source"`
}

type Snapshot struct {
	Demo        bool      `json:"demo"`
	GeneratedAt time.Time `json:"generatedAt"`
	Services    []Service `json:"services"`
	Edges       []Edge    `json:"edges"`
}

type entry struct {
	spec  Spec
	live  Service
	calls []string
}

type Catalog struct {
	mu    sync.RWMutex
	items map[string]*entry
}

func validate(n Node, calls []string) error {
	if !validID.MatchString(n.ID) || len(n.Name) > 128 || len(n.Desc) > 1024 ||
		len(n.Path) > 1024 || len(n.Listen) > 512 || len(calls) > 128 {
		return errors.New("invalid service id or field length")
	}
	switch n.Provider {
	case "", "native", "docker", "aliyun-rds", "aliyun-redis", "external":
	default:
		return errors.New("unsupported provider")
	}
	for _, id := range calls {
		if !validID.MatchString(id) {
			return errors.New("invalid dependency id")
		}
	}
	return nil
}

func (s Spec) validate() error {
	if err := validate(s.Node, s.Calls); err != nil {
		return err
	}
	switch s.Check {
	case "heartbeat", "manual":
		if s.Target != "" {
			return errors.New("unexpected probe target")
		}
	case "http":
		u, err := url.Parse(s.Target)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
			return errors.New("invalid HTTP target")
		}
	case "tcp":
		host, port, err := net.SplitHostPort(s.Target)
		number, e := strconv.Atoi(port)
		if err != nil || host == "" || e != nil || number < 1 || number > 65535 {
			return errors.New("invalid TCP target")
		}
	default:
		return errors.New("unsupported check")
	}
	return nil
}

func first(values ...string) string {
	for _, s := range values {
		if strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

func merge(fixed, reported Node) Node {
	return Node{
		ID:       fixed.ID,
		Name:     first(fixed.Name, reported.Name, fixed.ID),
		Desc:     first(fixed.Desc, reported.Desc),
		Provider: first(fixed.Provider, reported.Provider, "native"),
		Path:     first(fixed.Path, reported.Path),
		Listen:   first(fixed.Listen, reported.Listen),
	}
}

func New(specs []Spec) (*Catalog, error) {
	c := &Catalog{items: make(map[string]*entry)}
	for _, s := range specs {
		if s.Check == "" {
			s.Check = "heartbeat"
		}
		if err := s.validate(); err != nil {
			return nil, fmt.Errorf("service %q: %w", s.ID, err)
		}
		if _, ok := c.items[s.ID]; ok {
			return nil, fmt.Errorf("duplicate service %q", s.ID)
		}
		c.items[s.ID] = &entry{spec: s, live: Service{Node: merge(s.Node, Node{}), Check: s.Check, Status: "unknown"}}
	}
	return c, nil
}

func (c *Catalog) Heartbeat(r Report, now time.Time) error {
	if err := validate(r.Node, r.Calls); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.items[r.ID]
	if !ok {
		if len(c.items) >= 1024 {
			return errors.New("service limit reached")
		}
		e = &entry{spec: Spec{Node: Node{ID: r.ID}, Check: "heartbeat"}}
		c.items[r.ID] = e
	}
	if e.spec.Check != "heartbeat" {
		return errors.New("service does not accept heartbeats")
	}
	e.live = Service{Node: merge(e.spec.Node, r.Node), Check: "heartbeat", LastSeen: &now, Status: "up"}
	e.calls = append([]string(nil), r.Calls...)
	return nil
}

// Map preserves the last known edges when a service stops reporting.
func (c *Catalog) Map(now time.Time) Snapshot {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := Snapshot{GeneratedAt: now, Services: []Service{}, Edges: []Edge{}}
	missing := make(map[string]bool)
	for id, e := range c.items {
		s := e.live
		if s.Check == "heartbeat" && s.LastSeen != nil && now.Sub(*s.LastSeen) >= TTL {
			s.Status = "down"
		}
		out.Services = append(out.Services, s)
		// Merge by ordered pair. A reverse call is a different edge.
		sources := map[string]int{}
		for _, to := range e.spec.Calls {
			sources[to] |= 1
		}
		for _, to := range e.calls {
			sources[to] |= 2
		}
		for to, mask := range sources {
			if _, ok := c.items[to]; !ok {
				missing[to] = true
			}
			out.Edges = append(out.Edges, Edge{id, to, [...]string{"", "declared", "reported", "both"}[mask]})
		}
	}
	for id := range missing {
		out.Services = append(out.Services, Service{Node: Node{ID: id, Name: id, Provider: "external"}, Check: "manual", Status: "unknown"})
	}
	sort.Slice(out.Services, func(i, j int) bool { return out.Services[i].ID < out.Services[j].ID })
	sort.Slice(out.Edges, func(i, j int) bool {
		a, b := out.Edges[i], out.Edges[j]
		if a.From == b.From {
			return a.To < b.To
		}
		return a.From < b.From
	})
	return out
}
