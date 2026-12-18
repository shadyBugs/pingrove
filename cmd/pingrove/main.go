// Command pingrove serves a local catalog and a read-only dashboard.
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"time"

	"github.com/shadyBugs/pingrove/internal/catalog"
	"github.com/shadyBugs/pingrove/internal/server"
)

func main() {
	port := flag.String("port", "7464", "loopback HTTP port")
	config := flag.String("config", "", "path to local JSON service list")
	demo := flag.Bool("demo", false, "show a read-only fictional map without any probes")
	flag.Parse()
	if *demo && *config != "" {
		log.Fatal("choose either -demo or -config")
	}
	var specs []catalog.Spec
	if *config != "" {
		f, err := os.Open(*config)
		if err != nil {
			log.Fatal(err)
		}
		err = server.Decode(f, &specs)
		f.Close()
		if err != nil {
			log.Fatal(err)
		}
	}
	c, err := catalog.New(specs)
	if err != nil {
		log.Fatal(err)
	}
	token := os.Getenv("PINGROVE_TOKEN")
	if !*demo && token == "" {
		log.Print("heartbeat writes disabled (PINGROVE_TOKEN unset)")
	}
	srv := &http.Server{
		Addr:         "127.0.0.1:" + *port,
		Handler:      server.New(c, token, *demo),
		ReadTimeout:  5 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	go c.RunProbes(ctx)
	go func() {
		<-ctx.Done()
		deadline, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		srv.Shutdown(deadline)
	}()
	log.Printf("Pingrove at http://%s/", srv.Addr)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
