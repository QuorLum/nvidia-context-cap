# opencode-context-cap

An OpenCode V2 plugin that caps overstated model context windows so OpenCode auto-compacts at a realistic point and the context meter reflects usable capacity.

It is preconfigured for **NVIDIA NIM** models, which OpenCode's model catalog lists with 1,000,000–1,048,576 token context windows. By default, the plugin caps any NVIDIA model above **300,000 tokens** to 300,000, which makes OpenCode's default auto-compaction trigger at **255,000 tokens** instead of ~850,000.

## The problem

OpenCode calculates automatic compaction from the model catalog's context window:

```text
effective window = min(limit.input, limit.context)     // whichever limits are present
compaction trigger = effective window - compaction.buffer
```

`compaction.buffer` defaults to 15% of the window (at least 16K tokens). The same window is used for the context usage percentage shown to the user.

Many NVIDIA NIM models are published in `models.dev` with 1,000,000 or 1,048,576 token windows. With a 1M window:

| Displayed context window | Auto-compaction trigger | Usage shown at 171K tokens |
| ------------------------ | ----------------------- | -------------------------- |
| 1,000,000 (catalog)      | 850,000                 | ~17%                      |
| 1,048,576 (catalog)      | ~891,000                | ~16%                      |
| 300,000 (this plugin)    | 255,000                 | ~57%                      |
| 200,000 (optional setting) | 170,000               | ~86%                      |

In practice, long sessions on NVIDIA's hosted endpoint can fail long before 850K tokens. Requests may be rejected with HTTP 422 `input rejected by content safety screening`, HTTP 503, or HTTP 504 gateway errors at tens or hundreds of thousands of tokens. Because token usage is still far below the catalog threshold, OpenCode has no reason to compact; the session stalls while showing a low percentage, and the only way forward is often to compact manually, start a new session, or switch models.

## What this plugin does

The plugin registers a `ctx.model.transform` hook through the OpenCode V2 plugin API. For matching providers, it lowers `limit.context` (and `limit.input`, when present) to `maxContext`:

- **Only lowers limits.** Models whose context window is already at or below `maxContext` are not touched.
- **Applies to current and future models.** There is no hard-coded list of model IDs; any matching model above the cap is handled, including models added by future catalog updates.
- **Preserves output limits and other providers.** `limit.output` is untouched, and only selected providers are modified.
- **Requires no manual config entries per model.** Install the plugin and OpenCode picks it up.
- **No network calls, no API keys, no telemetry.**

### Models capped at the default 300,000 limit

Catalog values as of December 2026 (OpenCode v2.6.7):

| OpenCode model selector | Catalog context | Effective context | Auto-compacts at |
| --- | ---: | ---: | ---: |
| `nvidia/z-ai/glm-5.3-flash` | 1,000,000 | 300,000 | 255,000 |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | 1,000,000 | 300,000 | 255,000 |
| `nvidia/moonshotai/kimi-k3.1-pro` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/qwen/qwen4-35b-a3b` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/stepfun-ai/step-5-preview` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/thinkingmachines/inkling-2-mini` | 1,048,576 | 300,000 | 255,000 |
| `nvidia/thinkingmachines/inkling-2-small` | 1,048,576 | 300,000 | 255,000 |

NVIDIA models with smaller catalog windows (for example 131,072 or 262,144) are left unchanged.

## Requirements

- **OpenCode V2** with the `ctx.model.transform` plugin API. Tested on **v2.6.7**.
- No additional runtime dependencies beyond OpenCode itself.

OpenCode V1 does not provide this plugin API; use static per-model `limit` overrides in your configuration instead.

## Installation

### Option A: global auto-discovery (recommended, defaults only)

OpenCode V2 automatically loads immediate plugin directories from `~/.config/opencode/plugins/`. Clone the repository there:

```bash
mkdir -p ~/.config/opencode/plugins
git clone https://github.com/QuorLum/opencode-context-cap.git \
  ~/.config/opencode/plugins/opencode-context-cap
```

OpenCode detects the new plugin and reloads it automatically. If it does not appear in `opencode plugin list`, restart the background service:

```bash
opencode service restart
```

This installs the plugin with its defaults (`providers: ["nvidia"]`, `maxContext: 300000`) and does not require editing `opencode.jsonc`.

### Option B: explicit config with custom options

Place the plugin outside the auto-discovered directory:

```bash
mkdir -p ~/.config/opencode/plugin-src
git clone https://github.com/QuorLum/opencode-context-cap.git \
  ~/.config/opencode/plugin-src/opencode-context-cap
```

Then add it to `~/.config/opencode/opencode.jsonc` (or a project `opencode.jsonc`):

```jsonc
{
  "plugins": [
    {
      "package": "/home/you/.config/opencode/plugin-src/opencode-context-cap",
      "options": {
        "providers": ["nvidia"],
        "maxContext": 300000
      }
    }
  ]
}
```

Use an absolute path or a path relative to the config file. OpenCode reloads config changes live.

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `providers` | `string \| string[]` | `["nvidia"]` | Provider IDs to cap. Use `"*"` to match every provider, or a list such as `["nvidia", "openrouter"]`. |
| `maxContext` | `number` | `300000` | Maximum context window in tokens. Models above this value are lowered to it; models at or below it are unchanged. |

Invalid option values fall back to the defaults. Values are only applied downward, so a provider/model limit can never be raised by this plugin.

### Choosing a cap

- **`300000` (default):** auto-compaction runs at 255,000 tokens. A practical middle ground for long coding sessions.
- **`200000`:** auto-compaction runs at 170,000 tokens. Useful if you still encounter upstream failures before 255K, or want behavior matching a 200K-window model.
- **`150000`:** auto-compaction runs at 127,500 tokens. More aggressive; best for smaller/cheaper requests.

You can also tune `compaction.buffer` in OpenCode itself, but capping the window gives you both early compaction **and** a context percentage that matches the usable budget.

## Verify

Check that the plugin loaded:

```bash
opencode plugin list
```

You should see `opencode.context-cap` with source `local` (or the configured package path).

Check the effective model limits:

```bash
opencode api get /api/model \
  | jq '.data[] | select(.providerID == "nvidia") | {id, limit}'
```

A capped model should show `"context": 300000`. For a live session, the context usage endpoint reports the effective window and trigger:

```bash
opencode api get /api/experimental/session/<session-id>/context/usage \
  | jq '.data.window'
```

Example output after applying the default cap to a `nvidia/z-ai/glm-5.3-flash` session:

```json
{
  "measured": 171259,
  "limit": 300000,
  "compactionTrigger": 255000,
  "reserve": 45000
}
```

## Notes and limitations

- **300,000 is not an official NVIDIA context limit.** It is a practical, configurable default. The models may genuinely accept more tokens in some cases; the goal is to make OpenCode compact earlier instead of waiting for a ~850K trigger.
- **This reduces a class of long-session failures; it does not eliminate all NVIDIA API errors.** HTTP 422 `input rejected by content safety screening` comes from NVIDIA's moderation layer and can occur at almost any context size, including well below the cap, for reasons unrelated to context length. HTTP 503/504 responses are upstream availability/gateway errors. The plugin ensures OpenCode compacts at 255K rather than 850K, which bounds request size and drops stale history (including old attachments) sooner. If you still hit errors earlier, lower `maxContext` or start a fresh session.
- **Compaction is lossy.** OpenCode replaces older messages with a summary at the trigger. That is the intended behavior, but keep `maxContext` large enough for the work you do between compactions.
- **Catalog values change.** The table above is a snapshot from December 2026. The plugin does not depend on model IDs, so catalog additions/updates are handled dynamically.
- **No changes to OpenCode itself.** The plugin only modifies the in-memory model definitions for the running server. It does not edit config, API keys, session history, or files.
- **Output limits are unchanged.** Some NVIDIA catalog entries advertise very large output limits; this plugin does not modify them.

## Uninstall

- **Option A:** delete the plugin directory and restart/reload OpenCode:
  ```bash
  rm -rf ~/.config/opencode/plugins/opencode-context-cap
  ```
- **Option B:** remove the plugin entry from the `plugins` array in `opencode.jsonc`.

No other files or settings are modified, so there is nothing else to revert.

## Static config alternative (OpenCode V2)

If you prefer not to use a plugin, you can override model limits directly in `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "providers": {
    "nvidia": {
      "models": {
        "z-ai/glm-5.3-flash": {
          "limit": {
            "context": 300000,
            "input": 300000
          }
        }
      }
    }
  }
}
```

Repeat the `models` entry for every NVIDIA model you use. Unlike the plugin, static overrides are manual and do not automatically cover new models. Models whose catalog entry defines both `limit.input` and `limit.context` should override both.

## Development

The plugin is a single TypeScript file, [`index.ts`](./index.ts), using the OpenCode V2 server plugin SDK:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "opencode.context-cap",
  async setup(ctx) {
    await ctx.model.transform((editor) => {
      // inspect editor.list(), lower limits via editor.update(...)
    })
  },
})
```

To test changes locally, place or clone the repository under `~/.config/opencode/plugins/opencode-context-cap`, then verify with the commands in [Verify](#verify). Plugin changes under the config directory are reloaded by the running server.

Reference: [OpenCode plugin documentation — Server](https://opencode.ai/docs/build/plugins/server/) and [Configure plugins](https://opencode.ai/docs/plugins/).

## License

[MIT](./LICENSE) © 2026 Divyanshu Divymurti
