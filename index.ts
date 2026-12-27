import { Plugin } from "@opencode/plugin"

const DEFAULTS = {
  providers: ["nvidia"],
  maxContext: 300_000,
} as const

type Options = {
  providers?: unknown
  maxContext?: unknown
}

function resolveProviders(value: unknown): string[] {
  if (typeof value === "string" && value.trim().length > 0) {
    return [value.trim()]
  }

  if (Array.isArray(value)) {
    const providers = value
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => entry.trim())

    if (providers.length > 0) return providers
  }

  return [...DEFAULTS.providers]
}

function resolveMaxContext(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.floor(value)
  }

  return DEFAULTS.maxContext
}

export default Plugin.define({
  id: "opencode.context-cap",
  async setup(ctx) {
    const options = (ctx.options ?? {}) as Options
    const providers = resolveProviders(options.providers)
    const maxContext = resolveMaxContext(options.maxContext)
    const allProviders = providers.includes("*")

    await ctx.model.transform((editor) => {
      for (const model of editor.list()) {
        if (!allProviders && !providers.includes(model.providerID)) continue
        if (typeof model.limit?.context !== "number" || model.limit.context <= maxContext) continue

        editor.update(model.providerID, model.id, (draft) => {
          if (!draft.limit) return
          draft.limit.context = Math.min(draft.limit.context, maxContext)
          if (typeof draft.limit.input === "number") {
            draft.limit.input = Math.min(draft.limit.input, maxContext)
          }
        })
      }
    })
  },
})
