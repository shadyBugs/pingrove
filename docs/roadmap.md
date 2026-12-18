# Pingrove development notes

## Current scope

The dashboard answers three questions. Where does a service run? When did it last respond? Which other services does it call directly?

A service ID identifies one logical node. A direct edge is a pair of IDs. Calling the same dependency ten times still produces one edge. The sender reports an application-supplied set. Configured edges cover infrequent jobs and devices that cannot report. The initial scope excludes per-request traces, payload collection and cloud account access.

## Suggested next work

1. **Retain the inventory through restarts.** Persist the last received report, its timestamp and the direct dependency set. Keep configured fields authoritative. Never refresh a stale timestamp by restarting. Provide explicit retirement of old IDs.
2. **Simplify onboarding.** Add optional background scheduling and bounded retries for all three senders. A missing receiver must never block application startup. Make sender shutdown and error handling explicit.
3. **Reduce duplicate configuration.** Import opted-in Docker Compose metadata and declared edges from a local export. Keep probe targets under operator control. Let managed databases and Redis instances omit host paths. Test that an unavailable source cannot erase an existing service.
4. **Support independent hosts.** Scope credentials to permitted service IDs, protect reads, and distinguish per-instance status from a service summary before allowing a direct network listener.

These are proposals. Discuss configuration and compatibility before committing to protocol changes.
