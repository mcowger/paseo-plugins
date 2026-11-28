# Plexus activity

Live Plexus request activity, as a workspace tab or docked in the Paseo **Explorer**.

The panel mirrors the columns an operator actually reads on Plexus's admin Logs page — API, model,
tokens, cost, and performance — and updates as requests stream, so a busy Plexus can be watched without
leaving Paseo. Scope it to a single API key from the panel header when you only care about one client.

Paseo 0.17.5+. [Scope and design rationale](./docs/SCOPE.md).

## Setup

1. In Plexus, create or copy an **admin** key. `x-admin-key` is the only accepted header for the
   management endpoints, and `/v0/management/events` is where the live feed comes from.
2. Open **Settings → Plugins → Plexus activity** and fill in:
   - **Plexus URL** — where *this daemon* reaches Plexus, e.g. `http://localhost:4000`. A path prefix
     like `https://example.com/plexus` is supported.
   - **Admin key** — verified against `GET /v0/management/auth/verify` before it is stored.
3. Open it:
   - **Mobile: the sidebar row.** Open the sidebar (☰) and tap **Plexus activity**. On a compact layout
     Paseo's tab switcher only offers *New agent* / *New terminal*, so the sidebar is the entry point
     that exists there. It opens the full-screen view.
   - **Desktop: a tab or the dock.** *Open Plexus activity* opens a workspace tab, *Open Plexus activity
     in Explorer* docks it on the right, and the Explorer's own new-tab menu lists it.

   The compact Explorer overlay does not slide in for the dock command, so on a phone use the sidebar
   row instead.

The key is stored server-side in `$PASEO_HOME/plugin-settings/plexus-activity/config.json` (mode
`0600`). The settings screen never renders it back and no RPC returns it.

## What a row shows

Wide lists show a logs table with a column header row (`Status | Date | Key | API | Model | Tokens | Cost | Perf | Meta`).
Narrow lists show a compact card with the same fields.

- Status icon, local date and time, and the API key name.
- API: incoming→outgoing protocol labels, with stream, passthrough, raw and vision flags when set.
- Model: alias (bold), reasoning effort chip, service tier, and the muted `provider:model`.
- Tokens: input with cache read/write, output with reasoning tokens (`*` when estimated), and cost in USD.
- Perf: duration, time to first token, provider tokens/sec, and end-to-end tokens/sec. In-flight requests
  tick and show an estimated `~N t/s`.
- Meta: message count, tool-call count, tools defined, and the finish reason, shown when present.

Colours come only from Paseo theme tokens, and every icon is a lucide name (inline-SVG icons do not
render in the native app), so provider logos are lucide stand-ins. The panel keeps the newest 100 rows.
Not shown: attribution, source IP, and the vision fallthrough model name.

## How it works

```
Plexus  ──SSE──►  plugin server (owns the socket, folds rows, keeps a delta journal)
                        ▲
                        └── push deltas ── plugin client (Explorer panel)
```

Paseo 0.17.5 has server-to-client subscriptions. The panel receives a reset snapshot, then debounced deltas on
`plexus.activity.stream` as the server folds changes. A snapshot RPC re-syncs it on mount, on resume, and every
60 s as a backstop. The server keeps the SSE connection open regardless of whether the panel is mounted,
backfills from `GET /v0/management/usage` on every (re)connect, and falls back to REST polling when a proxy
buffers the event stream. In-flight durations are ticked locally at 2.5 Hz between pushes.

## Behaviour worth knowing

- **Proxy buffering.** Plexus sends no `X-Accel-Buffering: no`, so an nginx-style proxy can hold the
  stream. After 15 s without bytes the panel switches to *Polling* (usage re-read every 10 s); after 45 s
  it aborts and reconnects. The pill shows which mode is active.
- **Key scoping is exact.** Plexus's REST `apiKey` filter is a substring match, so the plugin filters by
  exact key name itself and never sends a scoped query.
- **Rejected keys do not retry.** A 401/403 halts the connection until the settings change.
- **USD only.** Plexus converts costs to a display currency client-side; this plugin always shows USD.
- **Limited keys.** Any configured API key works, but Plexus then scopes the stream to that key and
  refuses `GET /v0/management/keys`; the scope picker switches to a free-text key name.

## Development

```sh
npm install
npm run lint
npm run typecheck
npm test          # includes an esbuild + Hermes bytecode check of the client bundle
```

```sh
paseo plugin install ./plexus-activity
paseo plugin reload plexus-activity
paseo plugin logs plexus-activity
```

`npm test` includes `client/bundle.test.ts`, which reproduces Paseo's client compile (esbuild `es2020`,
CJS, host modules external), asserts no ES6 classes, enforces a 320 KB budget, and runs `hermesc` when
the host prebuilt is available. Changes still need a device smoke test: Settings → Plugins on iOS should
show no evaluation error.
