# frp tunnel

Tunnel provider that exposes a local HTTP service (a workspace service or any `tunnel.exposure.open` target) through a
self-hosted [frp](https://github.com/fatedier/frp) server. Requires Paseo 0.19.0 or later.

Each exposure runs `frpc` with a generated `http` proxy on the subdomain Paseo or the template chooses, and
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

Configure the server in Settings → frp tunnel. Then open a workspace's **Scripts** menu, pick a
running service, and choose **frp** under its tunnel providers (Paseo 0.19). Paseo shows the public
URL with Open, Copy and Stop, and closes the tunnel when the service stops or the workspace is
archived. The plugin only supplies the provider; the UI and lifecycle belong to Paseo.

### Hostname template

**Hostname template** sets each service URL's subdomain, e.g. `{project}-{branch}` →
`my-app-feature-login.<subdomain host>`. Variables: `{project}`, `{branch}`, `{worktree}`,
`{service}`, `{random}`. Values and the result are lowercased to a DNS label (letters, digits,
hyphens, max 63). Blank gives a random, unguessable `paseo-<hex>` label (Paseo's own
`<service>--<branch>--<project>` name is deliberately not used). A template without `{random}` is
guessable, and a name already in use on frps makes the exposure fail with frpc's error. Targets that
are not workspace services always get the random label.

Limitations: HTTP proxies only; ephemeral subdomains; no `frpc` reconnect reporting.
