# Pingrove HTTP v1

One deployment uses one stable ID per logical service. A heartbeat represents the latest state of that ID. Separate instances need distinct IDs if they should have separate health states. All timestamps use the server clock in UTC.

## Senders

All three senders make one request and return or raise an error on failure. Schedule a report about every 30 seconds outside the request path. A sender should report the known dependency set even while idle. A failed report can wait for the next tick.

| Environment | Meaning | Default |
| --- | --- | --- |
| `PINGROVE_TOKEN` | Shared write credential | Required for writes |
| `PINGROVE_URL` | HTTP or HTTPS base URL of the receiver | `http://127.0.0.1:7464` |
| `PINGROVE_NAME` | Display name | Service ID |
| `PINGROVE_DESC` | Purpose | Empty |
| `PINGROVE_PROVIDER` | Deployment provider | `native` |
| `PINGROVE_PATH` | Manually injected deployment directory | Empty |
| `PINGROVE_LISTEN` | Listener as displayed to the operator | Empty |

## POST /api/v1/heartbeat

Use `Authorization: Bearer <token>` and `Content-Type: application/json`. A body is limited to 32 KiB and contains one object. Unknown fields are rejected. Only `id` is required.

```json
{
  "id": "photos",
  "name": "Photos",
  "desc": "Photo library API",
  "provider": "docker",
  "path": "/srv/photos",
  "listen": "0.0.0.0:7080",
  "calls": ["db", "cache"]
}
```

- IDs match `^[a-z0-9][a-z0-9_.-]{0,62}$`. A body can include up to 128 dependency IDs. Duplicate pairs collapse. Cycles are allowed.
- Maximum UTF-8 byte lengths are 128 for `name`, 1024 each for `desc` and `path`, and 512 for `listen`.
- Providers are `native`, `docker`, `aliyun-rds`, `aliyun-redis` and `external`. This is metadata only.
- Each accepted body replaces prior reported metadata and outgoing edges. An omitted or empty `calls` clears the reported set. Nonempty local metadata takes precedence. Configured edges remain until the configuration changes.
- Reported values never initiate a connection. Heartbeats cannot change a manual, TCP or HTTP service. Dynamic registration stops at 1024 catalog entries.
- The server returns 204 on success, 400 for invalid input or a conflicting service, 401 for a wrong credential and 403 when writes are disabled. A 90-second heartbeat gap marks a previously active ID down.

## Local configuration

The `-config` option accepts a JSON array. Each entry has the same metadata and `calls` as a report, plus a `check` and an optional `target`. See [the example](../examples/services.json). Duplicate IDs and invalid configurations fail startup.

| Check | Target | Semantics |
| --- | --- | --- |
| `heartbeat` (default) | None | Unknown until the first report |
| `manual` | None | Inventory only, always unknown |
| `tcp` | Host and port | Open and close a connection |
| `http` | HTTP(S) URL | GET, no redirects, accept 200–299 |

Only trusted local files can configure probes. Checks run immediately and every 30 seconds with a three-second timeout. The probe address may differ from the listener. For example a container listening on `:6379` can publish `127.0.0.1:16379`. A managed database has no local directory and may only be reachable inside its private network.

## GET /api/v1/map

Read the current snapshot. The top-level fields are `demo`, `generatedAt`, `services` and `edges`. Arrays are sorted by ID or by ordered pair. The response never includes a token or probe target field.

Each service has the display metadata above, `check`, `status` (up, down or unknown), `lastSeen` (latest successful signal) and `lastChecked` (latest probe attempt). Both times may be null. A referenced ID without a record gets a temporary manual node until it registers or loses its last reference.

An edge has `from`, `to` and `source`. For `{"from":"photos","to":"db","source":"both"}`, the local configuration and the last Photos report both list db. Other sources are `declared` and `reported`. These describe the source of the relationship. They convey no request timing, volume or evidence of a successful connection.
