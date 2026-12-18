# Pingrove

Keep the service map at the level of direct caller and callee IDs. A report expresses the caller's current dependency set. Presence, reachability and declared dependencies are independent.

- Keep probe targets in trusted operator configuration. Metadata received from a sender must never trigger outbound requests.
- Keep Go, server-side TypeScript and Python senders aligned with [the HTTP contract](docs/protocol.md).
- Use fictional service IDs and loopback servers in tests. Keep credentials and local inventory out of the repository.
- Run `make verify` before submitting a change. Run `make verify-sdks` when changing a sender or the protocol.
- Check [the roadmap](docs/roadmap.md) for current limits and pending work.
