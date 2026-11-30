# frp tunnel

Tunnel provider that exposes a local HTTP service (Paseo `tunnel.exposure.open`) through a
self-hosted [frp](https://github.com/fatedier/frp) server. Requires Paseo 0.18.2 or later.

Each exposure runs `frpc` with a generated `http` proxy on a random `paseo-<16 hex>` subdomain, and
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

Limitations: HTTP proxies only; ephemeral subdomains; no `frpc` reconnect reporting.
