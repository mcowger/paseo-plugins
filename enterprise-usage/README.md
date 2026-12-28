# Claude, Codex, and OpenRouter usage

Use the sliders control in the sidebar footer to choose Claude, Codex, and OpenRouter bars, switch between horizontal and vertical meters, and hide Claude/Codex numeric values. OpenRouter values can be selected individually: today's spend, weekly spend, monthly spend, monthly quota percentage, monthly limit, and status. Status text is hidden unless selected. Hide all values for a bar-only view. Vertical bars have no text captions. Limits use compact dollar amounts such as `$10K`, including on mobile. Tap any bar for complete usage details and refresh controls. Provider and metric icons use embedded PNGs so they work on mobile without network access.

The sliders control sits beside the meters. The **Vertical meter height** slider sets one height for all three providers, from 16 to 240 pixels (default 56). Horizontal bars keep their existing thickness.

Meter fills are green below 75% used, yellow from 75% through 90%, and red above 90%. Colors follow usage consumed even when Codex displays the remaining allowance.

Choose hosts and individual accounts under **Hosts and accounts** in the sliders panel. Selected hosts appear together as separate bars; values are never added. The initial selection is the sidebar's own host. Host/account choices save on the device; display options save on the installation's host and apply to all selected bars. Details show the source host. Disconnected hosts retain cached readings marked stale, or show unavailable when no reading has been fetched.

## Install

```sh
paseo plugin install ~/workspace/paseo-plugins/enterprise-usage
```

Claude and Codex accounts come from Paseo's built-in usage reporting on each host: every OMP account, Claude Code and Codex CLI logins, and the other harness logins Paseo's Claude and Codex sources find. You only need this plugin on the host whose app shows the bars, plus any host whose OpenRouter key you want to see. Connect hosts in the app, then select them in the sliders panel. The built-in Claude, Codex and Oh My Pi usage sources must be enabled, and the `omp` executable must be on the daemon's PATH for OMP accounts. The Codex meter can display used or remaining usage. Both the Paseo app and source daemons require 0.23.0 or later.

Set `OPENROUTER_API_KEY` in the daemon's environment for OpenRouter. A management key is not required. Without the key the OpenRouter meter is hidden; failures show **Unavailable**, or **Stale** with the last successful values. Missing spend or limit fields are never treated as zero. If no monthly limit is reported, the quota bar remains unscaled and the summary uses a dash rather than assuming a budget.

## Data and privacy

The plugin reads no Claude, Codex or OMP credential. It asks each selected host for its usage reports, and Paseo's own sources handle logins, caching and rate limits. Each login Paseo reports is its own account, labelled with its source (**OMP**, **Claude** or **Codex**) in the settings panel and details, even when two are the same account. A provider with no login, and OpenRouter without a key, is not shown at all. If you saved an account choice with an earlier version of this plugin, all of that provider's accounts are shown until you choose again.

Hosts with `OPENROUTER_API_KEY` publish a separate **OpenRouter limits (Enterprise Usage)** report because Paseo's built-in OpenRouter source reports spend but no limit. The report adds no bars to Paseo's context meter. The key stays on the source host. Account selections are separate for each host. Remote OpenRouter refresh remains subject to Paseo's usage-source cache.

The OpenRouter reader calls `https://openrouter.ai/api/v1/key` from the daemon. Paseo's host reports discard limit fields, so this plugin reads the endpoint directly to obtain them. The key stays server-side and is never returned or logged. Automatic reads are cached for one minute; manual refresh bypasses that cache. Concurrent requests share one fetch. Failures preserve the last successful values and timestamp with a stale indicator.

The monthly scale uses the API key's limit only when its reset interval is monthly. Otherwise it uses the applicable monthly budget with the least remaining allowance; daily, weekly, and lifetime limits are not monthly limits. The bar and percentage show monthly spend relative to this quota; the dollar figure beside the bar shows today's spend. OpenRouter's UTC periods remain unchanged, but timezone labels are hidden. The plugin never changes billing limits.

Available budgets and windows depend on the account, organization and what Paseo's sources report; missing values are not treated as zero. **Refresh** asks the host to fetch that provider's accounts again. Failures keep the last successful reading with a stale indicator.

Claude and Codex balances are individual account usage allowances, not organization-wide billing totals. Their API-key, Bedrock and Vertex billing are not supported. OpenRouter reports only the configured API key's spend, not organization-wide spend or account credits.
