# Pingrove

[简体中文](README.zh-CN.md) · [Protocol](docs/protocol.md) · [Roadmap](docs/roadmap.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT](LICENSE)

Pingrove is a small, self-hosted service map for a home lab. Find where a service runs, when it last answered and which other services it calls. Follow a path from an application to a Docker cache, a NAS or a managed database.

The first version runs as one Go process with a built-in dashboard in Simplified Chinese. It keeps the current state in memory. The server and heartbeat senders use standard libraries.

![Pingrove demo with six services, direct dependencies and health states](docs/demo.png)

## Try the map

With Go 1.23 or newer, run these commands from a checkout.

```sh
go run ./cmd/pingrove -demo
```

Open [127.0.0.1:7464](http://127.0.0.1:7464/). Select **Photos** to see the services it calls. The sample includes a missing heartbeat and a manually tracked NAS. Demo mode uses fictional data, disables writes and makes no outgoing probes.

## Connect a service

Stop the demo first. Generate a temporary credential and run the server. The command below assumes a shell with OpenSSL available.

```sh
export PINGROVE_TOKEN="$(openssl rand -hex 32)"
go run ./cmd/pingrove
```

A sender needs the same credential. Pass it through your process manager or secret store. For a local test you can start the server in the background and run this request from the same shell.

```sh
curl --fail --silent --show-error \
  -H "Authorization: Bearer $PINGROVE_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"id":"photos","name":"Photos","listen":":7080","calls":["cache","db"]}' \
  http://127.0.0.1:7464/api/v1/heartbeat
```

The first successful report adds Photos. The other two IDs appear with unknown health until they report or get a configured check. Send the complete list every 30 seconds. A 90-second gap marks the reporter down and keeps its last known dependencies visible.

| Language | Sender | One report |
| --- | --- | --- |
| Go | [github.com/shadyBugs/pingrove/sdk](sdk/heartbeat.go) | `pingrove.Heartbeat(ctx, "photos", "cache", "db")` |
| Python | [pingrove.py](sdk/python/pingrove.py) | `heartbeat("photos", ["cache", "db"])` |
| TypeScript on Node.js | [pingrove.ts](sdk/typescript/pingrove.ts) | `await heartbeat("photos", ["cache", "db"])` |

The Python and TypeScript files can be copied directly into a server project. See [environment settings and failure handling](docs/protocol.md#senders). The senders run once per invocation and leave scheduling to the host.

## Track infrastructure

Copy [examples/services.json](examples/services.json) to `services.local.json` and edit the entries for your network. Then start Pingrove with `go run ./cmd/pingrove -config services.local.json`. The example checks a local TCP port for Docker Redis. Its managed PostgreSQL entry stays manual until you supply a real, reachable probe target.

- A local `path` is optional. Leave it empty for a managed service.
- An HTTP probe requires a 2xx response. A TCP check verifies that a connection opens. It cannot validate database credentials or a query.
- An arrow means the caller declared or reported the dependency. Pingrove does not capture requests, traces, credentials or SQL.
- On restart, the configured inventory is loaded again. Senders repopulate live data on their next report.

**Trust boundary.** The dashboard and read API are local and unauthenticated. A shared writer token allows updates to all heartbeat services. Keep the listener on loopback and use a trusted access layer for other machines. See [security and limitations](SECURITY.md).

## Development

```sh
make verify
make verify-sdks
```

The second command exercises the three senders against one local test server. It requires Node.js 24+ and Python 3.10+.
