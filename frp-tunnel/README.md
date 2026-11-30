# frp tunnel

Tunnel provider that exposes a local HTTP service (Paseo `tunnel.exposure.open`) through a
self-hosted [frp](https://github.com/fatedier/frp) server. Requires Paseo 0.18.2 or later (the manifest declares `>=0.18.1` only to work around [getpaseo/paseo#11488](https://github.com/getpaseo/paseo/issues/11488), which rejects the plugin on older apps).

Settings → frp tunnel configures the server. Each exposure runs `frpc` with a generated `http` proxy on a random `paseo-<16 hex>` subdomain, and
reports `https://<subdomain>.<subdomainHost>` once frpc logs `start proxy success`. Closing the
exposure stops frpc. The auth token is written to a `0600` temp config that is deleted afterwards.

## Requirements

- `frpc` 0.52+ (TOML config) on `PATH`, or set **Binary path**.
- An `frps` with `vhostHTTPPort` and `subdomainHost` configured, and wildcard DNS for
  `*.<subdomainHost>` pointing at it. Terminate TLS in front of frps for `https` URLs.

## Settings

| Setting | Meaning |
| --- | --- |
| Binary path | `frpc` binary; default `frpc` |
| Server address / port | frps endpoint (`serverAddr`, `serverPort`, default 7000) |
| Auth token | frps `auth.token`, if enabled. Stored in plugin settings (not encrypted) |
| Subdomain host | frps `subdomainHost` |
| Public scheme / port | URL scheme (default `https`) and port when not 443/80 |

## Using it

Configure the server in Settings → frp tunnel. Then, in any workspace with a `service` script from
`paseo.json`, a **Public URL** button appears in the workspace header. Per service it offers:

- **Expose via frp** (or **Start and expose via frp** when the service is stopped).
- **Copy / Open / Stop public URL** once exposed.
- **Start / Stop** the service itself. Stopping a service also closes its URL, and a URL closes
  whenever its service stops or changes port.

Starting and stopping services runs `paseo script start|stop` against the local daemon, because the
plugin API has no script control; the `paseo` CLI must be on the daemon's `PATH`.

### Hostname template

**Hostname template** sets each URL's subdomain, e.g. `{project}-{branch}` →
`my-app-feature-login.<subdomain host>`. Variables: `{project}`, `{branch}`, `{worktree}`,
`{service}`, `{random}`. Values and the result are lowercased to a DNS label (letters, digits,
hyphens, max 63). Blank means a random `paseo-<hex>` label. Without `{random}` the URL is guessable,
and a name already in use on frps makes the exposure fail with frpc's error.

The port is resolved by the plugin from the daemon, not supplied by the client. The daemon's
`tunnel.exposure.*` RPCs are not reachable from plugins, so these tunnels run inside this plugin and
do not appear in `tunnel.exposures.list`. The `frp` provider is still registered with the daemon for
any host feature that opens tunnels through it.

Limitations: HTTP proxies only; ephemeral subdomains; no `frpc` reconnect reporting.
