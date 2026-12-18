# Security

Pingrove is an early local tool intended for one trusted operator. The first release listens on IPv4 loopback. Local users can read the full inventory, internal addresses, paths and relationships without signing in. Treat that data as private.

## Deployment boundaries

- Demo mode sends no probes and refuses writes. Outside demo mode, heartbeat writes stay disabled until you set `PINGROVE_TOKEN`. Generate a long random token and store it outside the checkout.
- All holders of the shared writer token can register IDs and replace **any** heartbeat report. Use only mutually trusted senders. Do not distribute the credential to browsers or untrusted workloads.
- Keep access local. To connect multiple machines, provide your own authenticated private access layer with transport encryption. Restrict both reads and writes and forward a loopback Host header. Never expose the dashboard directly to the public internet.
- Only the operator's configuration file can schedule outbound probes. The process can connect to destinations on its network, so review targets before starting. HTTP probes do not follow redirects. Supply credential-free URLs.
- The UI displays any metadata you send. Never supply passwords, full connection strings, private keys, or unredacted command lines. Keep real inventory out of Git.

## Reporting

Use GitHub's private vulnerability reporting option if available. Otherwise open an issue requesting a private contact channel without disclosing the vulnerability. Omit addresses, credentials, real service names and incident data from public reports.
