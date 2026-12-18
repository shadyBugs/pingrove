# Contributing

Small, focused changes are welcome. Reproduce a bug with synthetic services and include a test for the behavior you changed.

## Local checks

Run `make verify` with Go 1.23 or newer. The tests use loopback listeners. For changes to the wire format or a sender, also run `make verify-sdks` with Python 3.10+ and Node.js 24+. Format Go files with `gofmt`.

## What belongs where

- `cmd/pingrove` loads trusted local configuration and binds the HTTP server.
- `internal/catalog` merges static and reported service metadata, records probe outcomes and builds directed edges.
- `internal/server` contains the HTTP handlers, embedded frontend and fictional demo.
- `sdk` holds the Go sender and the standalone Python and TypeScript senders.

Keep [the protocol](docs/protocol.md) and all three senders consistent. Include a short migration note for any breaking change. For dashboard changes, check keyboard navigation, narrow screens, cyclic relationships, unknown health, empty results and failed refreshes.

Use only example hosts and invented data in fixtures and screenshots. Exclude local inventories and credentials. Read [the security notes](SECURITY.md) before proposing a new way for remote input to reach local services.
