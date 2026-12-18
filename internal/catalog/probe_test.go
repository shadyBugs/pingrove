package catalog

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestProbes(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			w.WriteHeader(204)
		case "/redirect":
			http.Redirect(w, r, "/ok", 302)
		default:
			w.WriteHeader(500)
		}
	}))
	defer ts.Close()
	for _, test := range []struct {
		kind, target string
		ok           bool
	}{
		{"http", ts.URL + "/ok", true}, {"http", ts.URL + "/redirect", false}, {"http", ts.URL, false}, {"tcp", ts.Listener.Addr().String(), true},
	} {
		if got := probe(context.Background(), Spec{Check: test.kind, Target: test.target}); got != test.ok {
			t.Errorf("%s %s = %v", test.kind, test.target, got)
		}
	}
	c, err := New([]Spec{{Node: Node{ID: "web"}, Check: "http", Target: ts.URL + "/ok"}})
	if err != nil {
		t.Fatal(err)
	}
	then := time.Unix(999, 0)
	now := then.Add(time.Second)
	c.record("web", true, then)
	c.record("web", false, now)
	s := c.Map(now).Services[0]
	if s.Status != "down" || !s.LastSeen.Equal(then) || !s.LastChecked.Equal(now) {
		t.Fatal(s)
	}
}
