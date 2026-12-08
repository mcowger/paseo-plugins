# Claude, Codex, and OpenRouter usage

Use the sliders control in the sidebar footer to choose Claude, Codex, and OpenRouter bars, switch between horizontal and vertical meters, and hide Claude/Codex numeric values. OpenRouter values can be selected individually: today's spend, weekly spend, monthly spend, monthly quota percentage, monthly limit, and status. Status text is hidden unless selected. Hide all values for a bar-only view. Vertical bars have no text captions. Limits use compact dollar amounts such as `$10K`, including on mobile. Tap any bar for complete usage details and refresh controls. Provider and metric icons use embedded PNGs so they work on mobile without network access.

The sliders control sits beside the meters. The **Vertical meter height** slider sets one height for all three providers, from 16 to 240 pixels (default 56). Horizontal bars keep their existing thickness.

Meter fills are green below 75% used, yellow from 75% through 90%, and red above 90%. Colors follow usage consumed even when Codex displays the remaining allowance.

Choose hosts and individual accounts under **Hosts and accounts** in the sliders panel. Selected hosts appear together as separate bars; values are never added. The initial selection is the sidebar's own host. Host/account choices save on the device; display options save on the installation's host and apply to all selected bars. Details show the source host. Disconnected hosts retain cached readings marked stale, or show unavailable when no reading has been fetched.

## Install

```sh
paseo plugin install ~/workspace/paseo-plugins/enterprise-usage
```

The plugin runs on each Paseo daemon host whose accounts you want to see. Install this plugin version on every source host, and enable Paseo usage reporting there. Connect those hosts in the app, then select them in the sliders panel. For Claude, sign in to Anthropic in OMP, log in to Claude Code with OAuth (`claude auth login`), or both; for Codex, sign in to OpenAI Codex in OMP. The `omp` executable must be on that daemon's PATH. The Codex meter can display used or remaining usage. Both the Paseo app and source daemons require 0.18.1 or later.

Set `OPENROUTER_API_KEY` in the daemon's environment for OpenRouter. A management key is not required. Without the key the OpenRouter meter is hidden; failures show **Unavailable**, or **Stale** with the last successful values. Missing spend or limit fields are never treated as zero. If no monthly limit is reported, the quota bar remains unscaled and the summary uses a dash rather than assuming a budget.

## Data and privacy

The server obtains Claude and Codex access tokens from `omp token`, using the first OMP OAuth account for each provider and the daemon's OMP profile. OMP handles credential refresh and coordinates it with other OMP processes. For Claude it also reads Claude Code's OAuth login from `$CLAUDE_CONFIG_DIR/.credentials.json` (default `~/.claude/.credentials.json`). Claude Code refreshes that token itself; the plugin never refreshes or rewrites it, and shows the account as unavailable once it has expired. Each Claude source appears as its own account labelled with its source (**OMP** or **Claude Code**) in the settings panel and details, even when both are the same Anthropic account. A provider with no login, and OpenRouter without a key, is not shown at all. The plugin sends the Anthropic token to Anthropic's usage endpoint, and the Codex token and account ID to ChatGPT's usage endpoint. Credentials stay on the daemon and are never returned to the client. Sign in again in OMP or Claude Code if credential retrieval fails.

Each installation publishes usage readings through Paseo's usage-source API. Each report carries its data in the id of a single blank detail row with no bars, so Paseo's context meter shows no quota detail. The app reads those reports over its existing authenticated host connections. Tokens and API keys remain on the source hosts. Account IDs are scoped by host when selecting bars; identical IDs on different hosts stay separate. Remote refresh re-reads published reports and remains subject to Paseo's usage-source cache.

The OpenRouter reader calls `https://openrouter.ai/api/v1/key` from the daemon. Paseo's host reports discard limit fields, so this plugin reads the endpoint directly to obtain them. The key stays server-side and is never returned or logged. Automatic reads are cached for one minute; manual refresh bypasses that cache. Concurrent requests share one fetch. Failures preserve the last successful values and timestamp with a stale indicator.

The monthly scale uses the API key's limit only when its reset interval is monthly. Otherwise it uses the applicable monthly budget with the least remaining allowance; daily, weekly, and lifetime limits are not monthly limits. The bar and percentage show monthly spend relative to this quota; the dollar figure beside the bar shows today's spend. OpenRouter's UTC periods remain unchanged, but timezone labels are hidden. The plugin never changes billing limits.

These usage endpoints can change independently of the plugin. Available budgets and windows depend on the account and organization; missing values are not treated as zero. Claude's spend meter supports USD. Claude automatic reads are cached for two minutes with a 30-second manual-refresh minimum; Codex uses a one-minute cache and a 10-second manual-refresh minimum. Provider rate limits apply; failures preserve the last successful reading with a stale indicator.

Claude and Codex balances are individual account usage allowances, not organization-wide billing totals. Their API-key, Bedrock and Vertex billing are not supported. OpenRouter reports only the configured API key's spend, not organization-wide spend or account credits.
