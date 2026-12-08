# Paseo plugins

Plugins and local experiments for [Paseo](https://paseo.sh/), targeting the Paseo 0.17 plugin API and
`@getpaseo/*` SDK `0.17.5`; every plugin requires Paseo 0.17.5 or later. A plugin that needs a newer
host pins its own SDK version in `.paseo-sdk.json`.

Plugins use separate `index.client.tsx` and `index.server.ts` entries with strict `client/`,
`server/`, and `shared/` boundaries. See Paseo's [plugin guide](https://paseo.sh/docs/plugins.md)
when contributing changes.

## Plugins in this repository

- [Enterprise usage](./enterprise-usage/README.md): configurable, multi-host Claude, Codex, and OpenRouter meters. Requires Paseo 0.18.1 or later.
- [Vivid Activity](./vivid-activity/README.md): folding, timing, and OMP tool views.
- [Turn speed](./paseo-turn-speed/README.md): upstream fork with a minimal numeric composer pill.
- [Plexus activity](./plexus-activity/README.md): live Plexus request activity in the Explorer dock,
  fed by Plexus's SSE event stream and scoped optionally to one API key.
- [Skill picker](./skill-picker/README.md)
- [Super tasks](./super-tasks/README.md)
- [frp tunnel](./frp-tunnel/README.md): tunnel provider exposing local HTTP targets through a self-hosted frp server. Requires Paseo 0.18.2 or later.
- [Super browser](./super-browser/README.md): hard fork of [omercnet's shared-browser](https://github.com/omercnet/paseo-plugins/tree/main/paseo-shared-browser) with agent browser tools (snapshot, logs, ref actions, evaluate, HAR, network bodies) and key-code fixes. Requires Paseo 0.20.0 or later.
- [PlexusPi](./plexuspi/README.md): Pi subprocess provider with native child views,
  durable history, and Plexus-discovered context/service-tier controls. It requires
  the `plexus-pi` Pi extension, which is installed in Pi rather than shipped as a
  separate Paseo plugin.

## Sigma plugins

Poly-repo workspaces lives in the separate
`~/sigma/uncommon/sigma-paseo-plugins` repository.

## Continuing development through PlexusPi

Future work on PlexusPi will use PlexusPi itself. Start with its
[development workflow](./plexuspi/README.md#developing-through-plexuspi) and
[current docs index](./plexuspi/docs/README.md). Use the isolated daemon for changes
that would reload or stop the provider running your development conversation.

## Reference index and community registry

- [Community reference index](./examples/README.md): Extensive index of public Paseo plugins organized by architectural technique (surfaces, panels, timeline transformers, composer pills, providers, lifecycle automation, telemetry, themes) with source and registry links.
- [paseo.cafe](https://paseo.cafe/): The community plugin directory and registry. Machine-readable endpoints:
  - Catalog: [`https://paseo.cafe/api/plugins`](https://paseo.cafe/api/plugins)
  - LLM index: [`https://paseo.cafe/llms.txt`](https://paseo.cafe/llms.txt)
  - Registry repo: [`paseo-cafe/paseo-cafe/tree/main/registry`](https://github.com/paseo-cafe/paseo-cafe/tree/main/registry)

