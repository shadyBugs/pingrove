package catalog

import (
	"reflect"
	"testing"
	"time"
)

func TestTopologyAndExpiry(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	app := Spec{Node: Node{ID: "gallery", Name: "Gallery", Path: "/srv/gallery"}, Calls: []string{"db", "cache"}}
	db := Spec{Node: Node{ID: "db", Provider: "aliyun-rds"}, Check: "tcp", Target: "db.example.invalid:3306"}
	c, err := New([]Spec{app, db})
	if err != nil {
		t.Fatal(err)
	}
	if got := c.Map(start); len(got.Services) != 3 || got.Services[2].Status != "unknown" {
		t.Fatalf("initial: %+v", got)
	}
	r := Report{Node: Node{ID: "gallery", Path: "/container", Listen: ":8080"}, Calls: []string{"db", "db", "files"}}
	if err := c.Heartbeat(r, start); err != nil {
		t.Fatal(err)
	}
	if err := c.Heartbeat(Report{Node: Node{ID: "files"}, Calls: []string{"gallery"}}, start); err != nil {
		t.Fatal(err)
	}
	got := c.Map(start.Add(89 * time.Second))
	want := []Edge{{"files", "gallery", "reported"}, {"gallery", "cache", "declared"}, {"gallery", "db", "both"}, {"gallery", "files", "reported"}}
	if !reflect.DeepEqual(got.Edges, want) {
		t.Fatalf("edges: %+v", got.Edges)
	}
	s := got.Services[3]
	if s.ID != "gallery" || s.Path != "/srv/gallery" || s.Listen != ":8080" || s.Status != "up" {
		t.Fatalf("metadata: %+v", s)
	}
	stale := c.Map(start.Add(90 * time.Second))
	if stale.Services[3].Status != "down" || len(stale.Edges) != 4 {
		t.Fatal("expiry must retain inventory and topology")
	}
	if err := c.Heartbeat(Report{Node: Node{ID: "gallery"}}, start.Add(100*time.Second)); err != nil {
		t.Fatal(err)
	}
	if got := c.Map(start.Add(101 * time.Second)); len(got.Edges) != 3 || got.Services[3].Status != "up" {
		t.Fatalf("refresh: %+v", got)
	}
}

func TestStaticChecksCannotBeOverwritten(t *testing.T) {
	c, err := New([]Spec{{Node: Node{ID: "cache"}, Check: "manual"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range []Report{{Node: Node{ID: "cache"}}, {Node: Node{ID: "bad id"}}, {Node: Node{ID: "api"}, Calls: []string{"bad id"}}} {
		if c.Heartbeat(r, time.Now()) == nil {
			t.Fatalf("accepted %+v", r)
		}
	}
	if len(c.Map(time.Now()).Services) != 1 {
		t.Fatal("rejected report changed inventory")
	}
}

func TestRejectInvalidCatalog(t *testing.T) {
	a := Spec{Node: Node{ID: "a"}}
	cases := [][]Spec{
		{a, a},
		{{Node: a.Node, Check: "http", Target: "file:///etc/example"}},
		{{Node: a.Node, Check: "tcp", Target: "example.org"}},
		{{Node: a.Node, Check: "tcp", Target: "example.org:99999"}},
		{{Node: a.Node, Check: "heartbeat", Target: "x"}},
		{{Node: Node{ID: "a", Provider: "typo"}}},
	}
	for _, specs := range cases {
		if _, err := New(specs); err == nil {
			t.Fatalf("accepted %+v", specs)
		}
	}
}
