/**
 * Host half of the DeepSeek balance strip.
 *
 * Two responsibilities:
 *
 * 1. One trusted route serving the account balance that the browser strip
 *    polls (`GET /user/balance` on the DeepSeek open platform — a free
 *    account query: no model request, no tokens, no spend). The API key
 *    stays on the Host; the route answers derived numbers only. Failures
 *    are reported by cause (timeout / network / rate-limited / upstream)
 *    so the strip never hides what went wrong behind one vague message.
 *
 * 2. The `balanceCost` session projection: a durable, per-conversation
 *    spend fold. Every billed assistant settlement contributes its
 *    provider-reported buckets priced at the peak/off-peak rate in effect
 *    when the request ran (Beijing time), under the model's own rate card,
 *    mirroring the token-meter usage fold's replace-on-resettle semantics.
 *    Switching conversations therefore shows that conversation's own
 *    spend: the projection state is keyed per session.
 *
 *    The same fold keeps a Beijing-day ledger, so a conversation also knows
 *    how much of its spend landed on each of the last 7 days.
 *
 * 3. A second trusted route (`/dsh-balance-panel/today`) folding those day
 *    ledgers across every conversation: the strip prices one conversation,
 *    so an account-wide "today" (and the 7-day trend beside it) has to be
 *    summed over the whole session corpus. It reads the projection through
 *    `sessionQuery`'s observations, so live and stored conversations answer
 *    from exactly the same fold, and it visits only conversations whose
 *    header or last-prompt lies inside the window.
 *
 * Every request to either route passes the composition's `connection` trust
 * fence first (`requestRejection`): its Host/Origin fence defeats DNS
 * rebinding and cross-site calls, and its browser authentication gates
 * every caller.
 */
import { z } from 'zod'

export const inject = ['webServer', 'connection', 'sessionProjections']

/** Host configuration defaults; override fields in the row's `config`. */
const DEFAULTS = {
  /** Credential reference / environment variable naming the API key. */
  apiKeyEnv: 'DEEPSEEK_API_KEY',
  /** DeepSeek open-platform API origin. */
  apiBaseURL: 'https://api.deepseek.com',
  /** Seconds a successful answer is reused before the next upstream query. */
  cacheSeconds: 30,
  /** Deadline of one upstream balance query, in milliseconds. */
  requestTimeoutMs: 20000,
  /** Extra model rate cards: `[{ match, hit, miss, write?, out }]`, CNY per 1M tokens (off-peak). */
  rates: [],
  /** Extra/overriding balance sources: `[{ id, provider?, model?, kind, label?, apiKeyEnv, apiBaseURL? }]`. */
  sources: [],
}

/**
 * Built-in balance sources: which account a model's provider bills against
 * and which protocol its balance endpoint speaks. A `sources` config entry
 * with the same id overrides its built-in. `kind` selects the response
 * parser: `deepseek` (`/user/balance`), `mimo` (`/v1/platform/balance`),
 * `mimo-plan` (`/v1/platform/token_plan`).
 */
const BUILTIN_SOURCES = [
  {
    id: 'deepseek', provider: 'deepseek', kind: 'deepseek', label: 'DeepSeek',
    apiKeyEnv: 'DEEPSEEK_API_KEY', apiBaseURL: 'https://api.deepseek.com',
  },
  {
    id: 'mimo-plan-cn', provider: 'xiaomi-token-plan-cn', kind: 'mimo-plan', label: 'MiMo',
    apiKeyEnv: 'XIAOMI_TOKEN_PLAN_CN_API_KEY', apiBaseURL: 'https://token-plan-cn.xiaomimimo.com/v1',
  },
  {
    id: 'mimo-plan-sgp', provider: 'xiaomi-token-plan-sgp', kind: 'mimo-plan', label: 'MiMo',
    apiKeyEnv: 'XIAOMI_TOKEN_PLAN_SGP_API_KEY', apiBaseURL: 'https://token-plan-sgp.xiaomimimo.com/v1',
  },
  {
    id: 'mimo-plan-ams', provider: 'xiaomi-token-plan-ams', kind: 'mimo-plan', label: 'MiMo',
    apiKeyEnv: 'XIAOMI_TOKEN_PLAN_AMS_API_KEY', apiBaseURL: 'https://token-plan-ams.xiaomimimo.com/v1',
  },
  {
    id: 'mimo', provider: 'xiaomi', model: 'mimo', kind: 'mimo', label: 'MiMo',
    apiKeyEnv: 'XIAOMI_API_KEY', apiBaseURL: 'https://api.xiaomimimo.com/v1',
  },
]

/**
 * Resolve the balance source for one route: provider id first (exact, then
 * the longest provider substring — so `xiaomi-token-plan-cn` beats `xiaomi`),
 * then a model-name substring from entries that declare one.
 */
function resolveSource(sources, provider, model) {
  const route = String(provider ?? '').toLowerCase()
  const name = String(model ?? '').toLowerCase()
  let best
  for (const source of sources) {
    const needle = String(source.provider ?? '').toLowerCase()
    if (needle.length === 0 || !route.includes(needle)) continue
    if (best === undefined || needle.length > String(best.provider ?? '').toLowerCase().length) best = source
  }
  if (best !== undefined) return best
  for (const source of sources) {
    const needle = String(source.model ?? '').toLowerCase()
    if (needle.length > 0 && name.includes(needle)) return source
  }
  return undefined
}

/** Normalize one balance endpoint's body per protocol; throws on an unexpected shape. */
function parseBalance(kind, body) {
  const str = value => (typeof value === 'string' ? value : '0')
  if (kind === 'mimo-plan') {
    const total = Number(body?.quota?.total_credits)
    const used = Number(body?.quota?.used_credits)
    if (!Number.isFinite(total) || !Number.isFinite(used)) throw new Error('unexpected token_plan body')
    return {
      is_available: total - used > 0,
      summary: {
        planCode: str(body?.plan_code),
        endAt: str(body?.period?.end_at),
        totalCredits: total,
        usedCredits: used,
        leftCredits: Math.max(0, total - used),
      },
    }
  }
  const info = Array.isArray(body?.balance_infos) ? body.balance_infos[0] : undefined
  if (info === undefined) throw new Error('unexpected balance body')
  if (kind === 'mimo') {
    return {
      is_available: body?.is_available === true,
      summary: {
        currency: str(info.currency) || 'CNY',
        total: str(info.total_available),
        cash: str(info.cash_balance),
        gift: str(info.gift_balance),
        frozen: str(info.frozen_balance),
        creditAvailable: str(info.credit_available),
        creditLimit: str(info.credit_limit),
      },
    }
  }
  return {
    is_available: body?.is_available === true,
    summary: {
      currency: str(info.currency),
      total: str(info.total_balance),
      topped: str(info.topped_up_balance),
      granted: str(info.granted_balance),
    },
  }
}

/**
 * Official CNY rates per 1M tokens (off-peak; peak multiplies `peakFactor`),
 * from the DeepSeek pricing page. `hit` is cache-hit input, `miss` uncached
 * input, `write` cache-write input (DeepSeek reports none; kept for providers
 * that do), `out` output. DeepSeek's own cards carry the peak/off-peak factor
 * (2) because the platform bills that way; custom `rates` entries are flat
 * unless their config names a `peakFactor`. Prices change rarely — bump the
 * projection's `stateVersion` to rebuild history if they ever do.
 */
const RATES = {
  flash: { hit: 0.02, miss: 1, write: 1, out: 4, peakFactor: 2 },
  pro: { hit: 0.15, miss: 4.5, write: 4.5, out: 13.5, peakFactor: 2 },
}

/** Beijing time (UTC+8) is DeepSeek's billing clock, regardless of viewer. */
const BEIJING_OFFSET_MS = 8 * 3600 * 1000
/** Peak windows as Beijing minutes-of-day: [start, end). */
const PEAK_WINDOWS = [[540, 720], [840, 1080]]

/** Peak pricing in effect at one instant: Beijing weekdays 09:00–12:00 and 14:00–18:00. */
function isPeak(time) {
  const b = new Date(time + BEIJING_OFFSET_MS)
  if (b.getUTCDay() < 1 || b.getUTCDay() > 5) return false
  const minute = b.getUTCHours() * 60 + b.getUTCMinutes()
  return PEAK_WINDOWS.some(([from, to]) => minute >= from && minute < to)
}

/** The Beijing calendar day (YYYY-MM-DD) of one instant — the billing clock, not the viewer's. */
const beijingDateKey = time => new Date(time + BEIJING_OFFSET_MS).toISOString().slice(0, 10)

/**
 * Day buckets retained per session: the 7-day trend plus one slot of slack, so
 * a request that settles just across midnight cannot drop the bucket a late
 * replacement still has to subtract from.
 */
const DAY_RETENTION = 8

/** The 7 Beijing days a day figure is asked about, oldest first, ending today. */
const DAY_WINDOW = 7

/** Bound one day ledger to its newest `DAY_RETENTION` dates. */
function pruneDays(days) {
  const keys = Object.keys(days)
  if (keys.length <= DAY_RETENTION) return days
  keys.sort()
  const kept = {}
  for (const key of keys.slice(keys.length - DAY_RETENTION)) kept[key] = days[key]
  return kept
}

/**
 * Rate resolution: a custom `rates` config entry whose `match` occurs in the
 * model name wins, then the built-in DeepSeek cards. `matched` false means
 * the model is outside the known tables and was priced at the nearest card
 * (pro), which the projection reports so the dialog can flag the estimate.
 */
function resolveRates(model, custom) {
  const name = String(model ?? '')
  const lower = name.toLowerCase()
  for (const entry of custom) {
    if (lower.includes(entry.match.toLowerCase())) return { rates: entry, matched: true }
  }
  if (/flash|chat/i.test(name)) return { rates: RATES.flash, matched: true }
  if (/pro|reasoner/i.test(name)) return { rates: RATES.pro, matched: true }
  return { rates: RATES.pro, matched: false }
}

const round6 = value => Math.round(value * 1e6) / 1e6

/** One balance answer ready for the wire; `at` is when the payload was fetched. */
const withMeta = (payload, cached, at) => ({
  ...payload,
  fetchedAt: new Date(at).toISOString(),
  cached,
})

/** Projection value schemas, zod as the shipping units use (`.parse` is the runtime contract). */
const bucketsShape = {
  uncachedInputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  cacheWriteTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
}
/** One day ledger: Beijing date (`YYYY-MM-DD`) → CNY accumulated that day. */
const daysShape = z.record(z.string(), z.number().nonnegative())
const viewSchema = z.object({
  costCNY: z.number().nonnegative(),
  ...bucketsShape,
  models: z.array(z.string()).max(12),
  unmatched: z.array(z.string()).max(12),
  byModel: z.record(z.string(), z.number().nonnegative()),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  days: daysShape,
}).strict()
const stateSchema = z.object({
  totals: z.object({ costCNY: z.number().nonnegative(), ...bucketsShape }).strict(),
  last: z.object({
    turn: z.number().int().nonnegative(),
    step: z.number().int().nonnegative(),
    buckets: z.object(bucketsShape).strict(),
    costCNY: z.number().nonnegative(),
    model: z.string(),
    day: z.string().nullable(),
  }).strict().nullable(),
  lastModel: z.string().nullable(),
  lastProvider: z.string().nullable(),
  models: z.array(z.string()).max(12),
  unmatched: z.array(z.string()).max(12),
  byModel: z.record(z.string(), z.number().nonnegative()),
  inheritedUntil: z.number().int().nonnegative(),
  days: daysShape,
}).strict()

/** The last usage sample embedded in an Assistant settlement's stream, if any. */
function streamUsage(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let i = stream.length - 1; i >= 0; i--) {
    const record = stream[i]
    if (record?.type === 'chunk' && record.chunk?.type === 'usage' && record.chunk.usage !== undefined) {
      return record.chunk.usage
    }
  }
  return undefined
}

/** The usage one durable Assistant settlement reports for its attempt, if any. */
function usageOf(event) {
  if (event.type === 'assistant/message' && event.data?.usage !== undefined) return event.data.usage
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  return streamUsage(event.data?.stream)
}

/** CNY cost of one attempt's usage under its model and moment (rates are per 1M tokens). */
function costOf(usage, model, time, custom) {
  const { rates } = resolveRates(model, custom)
  const base = (Number(usage.inputTokens) || 0) * rates.miss
    + (Number(usage.cacheReadTokens) || 0) * rates.hit
    + (Number(usage.cacheWriteTokens) || 0) * rates.write
    + (Number(usage.outputTokens) || 0) * rates.out
  return round6((base / 1_000_000) * (isPeak(time) ? rates.peakFactor ?? 1 : 1))
}

/** Keep a bounded, deduplicated list of model names. */
const pushUnique = (list, name) =>
  (list.includes(name) || list.length >= 12 ? list : [...list, name])

const zeroBuckets = () => ({
  uncachedInputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
})

/** Fold throws must never poison the projection drive; count them for the route. */
let foldFailures = 0

/** Replace one settlement's contribution when the same attempt resettle. */
const addReplacing = (totals, previous, next, cost) => {
  const prior = previous?.buckets ?? zeroBuckets()
  return {
    costCNY: round6(totals.costCNY - (previous ? previous.costCNY : 0) + cost),
    uncachedInputTokens: totals.uncachedInputTokens - prior.uncachedInputTokens + next.uncachedInputTokens,
    cacheReadTokens: totals.cacheReadTokens - prior.cacheReadTokens + next.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens - prior.cacheWriteTokens + next.cacheWriteTokens,
    outputTokens: totals.outputTokens - prior.outputTokens + next.outputTokens,
  }
}

/**
 * Per-model ledger after one settlement: the replaced contribution leaves its
 * own model's row, and the new cost joins the priced model's row. Empty rows
 * disappear so the dialog lists only models that actually spent.
 */
const withModelCost = (byModel, previous, priced, cost) => {
  const next = { ...byModel }
  if (previous !== null) {
    const left = round6((next[previous.model] ?? 0) - previous.costCNY)
    if (left > 0) next[previous.model] = left
    else delete next[previous.model]
  }
  const total = round6((next[priced] ?? 0) + cost)
  if (total > 0) next[priced] = total
  else delete next[priced]
  return next
}

/**
 * The day ledger after one settlement: the replaced contribution leaves the day
 * it was billed on, and the new cost joins its own Beijing day. A settlement
 * that this log inherited from its fork parent carries no day at all
 * (`day === null`), so a subagent's copy of the parent's prefix is never billed
 * twice in the account-wide day figure.
 */
const withDayCost = (days, previous, day, cost) => {
  if (previous?.day == null && day === null) return days
  const next = { ...days }
  if (previous?.day != null) {
    const left = round6((next[previous.day] ?? 0) - previous.costCNY)
    if (left > 0) next[previous.day] = left
    else delete next[previous.day]
  }
  if (day !== null) {
    const total = round6((next[day] ?? 0) + cost)
    if (total > 0) next[day] = total
    else delete next[day]
  }
  return pruneDays(next)
}

/**
 * The `balanceCost` projection unit: per-conversation spend, priced at each
 * request's own peak/off-peak rate and model. The settlement fold mirrors
 * token-meter's `tokenUsage` semantics: a final assistant-message sample
 * replaces streaming usage from the same attempt, and `llm/retry-started`
 * closes the replacement slot so a retried attempt adds to the total. The
 * state records which models were priced (and which fell outside the rate
 * tables) so the dialog can show — and flag — the accounting basis.
 *
 * The same fold also keeps a Beijing-day ledger (`days`), which is what the
 * account-wide "today" figure sums across conversations: a session total alone
 * cannot say how much of it was spent today. Events below `inheritedUntil` are
 * fork-inherited history — they belong to the parent's ledger, so they still
 * count toward this conversation's total (unchanged behavior) but never toward
 * a day bucket.
 */
const balanceCostProjection = custom => ({
  key: 'balanceCost',
  stateVersion: 5,
  stateSchema,
  init: (_header, inheritedEventCount) => ({
    totals: { costCNY: 0, ...zeroBuckets() },
    last: null,
    lastModel: null,
    lastProvider: null,
    models: [],
    unmatched: [],
    byModel: {},
    inheritedUntil: Number(inheritedEventCount) || 0,
    days: {},
  }),
  apply: (state, event) => {
    try {
    if (event.type === 'llm/retry-started') {
      return state.last !== null && state.last.turn === event.data.turn && state.last.step === event.data.step
        ? { ...state, last: null }
        : state
    }
    if (event.type === 'request/header') {
      const model = event.data?.header?.model
      return typeof model === 'string' && model.length > 0 && model !== state.lastModel
        ? { ...state, lastModel: model }
        : state
    }
    const usage = usageOf(event)
    if (usage === undefined) {
      if (event.type === 'assistant/message') {
        const source = event.data?.message?.source
        const model = typeof source?.model === 'string' && source.model.length > 0 ? source.model : undefined
        const provider = typeof source?.provider === 'string' && source.provider.length > 0 ? source.provider : undefined
        if ((model === undefined || model === state.lastModel)
          && (provider === undefined || provider === state.lastProvider)) return state
        return {
          ...state,
          ...model === undefined ? {} : { lastModel: model },
          ...provider === undefined ? {} : { lastProvider: provider },
        }
      }
      return state
    }
    const source = event.type === 'assistant/message' ? event.data?.message?.source : undefined
    const model = source?.model ?? state.lastModel ?? ''
    const provider = source?.provider ?? state.lastProvider ?? ''
    const resolved = resolveRates(model, custom)
    const cost = costOf(usage, model, event.time, custom)
    const buckets = {
      uncachedInputTokens: Number(usage.inputTokens) || 0,
      cacheReadTokens: Number(usage.cacheReadTokens) || 0,
      cacheWriteTokens: Number(usage.cacheWriteTokens) || 0,
      outputTokens: Number(usage.outputTokens) || 0,
    }
    const previous = state.last !== null
      && state.last.turn === event.data.turn
      && state.last.step === event.data.step
      ? state.last
      : null
    const priced = model.length > 0 ? model : '?'
    // Fork-inherited events replay in a child's log but were billed against the
    // parent's day ledger; only events this log owns join a day bucket.
    const day = event.seq >= (state.inheritedUntil ?? 0) ? beijingDateKey(event.time) : null
    return {
      totals: addReplacing(state.totals, previous, buckets, cost),
      last: {
        turn: event.data.turn,
        step: event.data.step,
        buckets,
        costCNY: cost,
        model: priced,
        day,
      },
      lastModel: model.length > 0 ? model : state.lastModel,
      lastProvider: provider.length > 0 ? provider : state.lastProvider,
      models: pushUnique(state.models, priced),
      unmatched: resolved.matched ? state.unmatched : pushUnique(state.unmatched, priced),
      byModel: withModelCost(state.byModel, previous, priced, cost),
      inheritedUntil: state.inheritedUntil ?? 0,
      days: withDayCost(state.days ?? {}, previous, day, cost),
    }
    } catch (error) {
      foldFailures += 1
      if (foldFailures <= 3) console.error('[dsh-balance-panel] balanceCost fold error:', error)
      return state
    }
  },
  wire: {
    viewSchema,
    view: state => ({
      costCNY: state.totals.costCNY,
      uncachedInputTokens: state.totals.uncachedInputTokens,
      cacheReadTokens: state.totals.cacheReadTokens,
      cacheWriteTokens: state.totals.cacheWriteTokens,
      outputTokens: state.totals.outputTokens,
      models: state.models,
      unmatched: state.unmatched,
      byModel: state.byModel,
      provider: state.lastProvider,
      model: state.lastModel,
      days: state.days,
    }),
    summary: false,
  },
})

export function apply(ctx, config = {}) {
  const cfg = { ...DEFAULTS, ...config }
  const cacheMs = Math.max(0, Number(cfg.cacheSeconds) * 1000)
  const timeoutMs = Math.max(1000, Number(cfg.requestTimeoutMs))

  /** One source per id; a config entry with the same id overrides its built-in. */
  const sourceById = new Map()
  for (const source of [...BUILTIN_SOURCES, ...(Array.isArray(cfg.sources) ? cfg.sources : [])]) {
    if (source !== null && typeof source === 'object'
      && typeof source.kind === 'string' && typeof source.apiKeyEnv === 'string') {
      sourceById.set(String(source.id ?? source.label ?? ''), source)
    }
  }
  const sourceList = [...sourceById.values()]
  const fallbackSource = sourceById.get('deepseek') ?? sourceList[0]

  /**
   * Resolve an API key for one source: an installed credential store is
   * authoritative, including absence; only compositions without one read the
   * launch environment. Store failures fall through to the ambient key.
   */
  const resolveApiKey = async envName => {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const hit = await credentials.resolve(envName)
        if (hit !== undefined) {
          return typeof hit.value === 'string' && hit.value.length > 0 ? hit.value : undefined
        }
      } catch {
        // A store failure must not hide an ambient launch key.
      }
    }
    const ambient = process.env[envName]
    return typeof ambient === 'string' && ambient.length > 0 ? ambient : undefined
  }

  /** One upstream query against a source's balance endpoint. */
  const load = async source => {
    const key = await resolveApiKey(source.apiKeyEnv)
    if (key === undefined) return { ok: false, code: 'missing-key' }
    const base = String(source.apiBaseURL ?? cfg.apiBaseURL).replace(/\/+$/, '')
    const path = source.kind === 'mimo-plan' ? '/platform/token_plan'
      : source.kind === 'mimo' ? '/platform/balance'
      : '/user/balance'
    let res
    try {
      res = await fetch(`${base}${path}`, {
        method: 'GET',
        headers: { accept: 'application/json', authorization: `Bearer ${key}`, 'x-api-key': key },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      return { ok: false, code: timedOut ? 'timeout' : 'network' }
    }
    if (res.status === 401 || res.status === 403) return { ok: false, code: 'invalid-key' }
    if (res.status === 429) return { ok: false, code: 'rate-limited' }
    if (!res.ok) return { ok: false, code: 'upstream', status: res.status }
    let body
    try {
      body = await res.json()
    } catch {
      return { ok: false, code: 'upstream' }
    }
    let parsed
    try {
      parsed = parseBalance(source.kind, body)
    } catch {
      return { ok: false, code: 'upstream' }
    }
    return {
      ok: true,
      source: { id: source.id, label: source.label ?? source.id, kind: source.kind },
      is_available: parsed.is_available,
      summary: parsed.summary,
    }
  }

  /** One retry on a transient failure (timeout / network / upstream 5xx). */
  const loadWithRetry = async source => {
    const first = await load(source)
    const transient = first.ok === false
      && (first.code === 'timeout' || first.code === 'network'
        || (first.code === 'upstream' && (first.status === undefined || first.status >= 500)))
    if (!transient) return first
    await new Promise(resolve => setTimeout(resolve, 1500))
    return load(source)
  }

  /** Cached balance per source: one upstream query per cache window, shared by callers. */
  const caches = new Map()
  const inflightBySource = new Map()
  const balanceFor = async (source, refresh = false) => {
    const cached = caches.get(source.id)
    if (!refresh && cached !== undefined && Date.now() - cached.at < cacheMs) {
      return withMeta(cached.payload, true, cached.at)
    }
    let inflight = inflightBySource.get(source.id)
    if (inflight === undefined) {
      inflight = loadWithRetry(source).then(payload => {
        inflightBySource.delete(source.id)
        const at = Date.now()
        if (payload.ok === true) caches.set(source.id, { at, payload })
        return { payload, at }
      }, error => {
        inflightBySource.delete(source.id)
        throw error
      })
      inflightBySource.set(source.id, inflight)
    }
    const { payload, at } = await inflight
    return withMeta(payload, false, at)
  }

  /** Answer an untrusted/unauthenticated request; true when it was rejected. */
  const rejected = (req, res) => {
    const rejection = ctx.get('connection')?.requestRejection?.(req)
    if (rejection === undefined) return false
    res.statusCode = rejection
    res.end()
    return true
  }

  /** The deployment's default model route, for requests that name none yet. */
  const defaultSelection = () => {
    try {
      const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
      return {
        provider: typeof selection?.provider === 'string' ? selection.provider
          : typeof selection?.providerId === 'string' ? selection.providerId
          : undefined,
        model: typeof selection?.model === 'string' ? selection.model
          : typeof selection?.modelId === 'string' ? selection.modelId
          : undefined,
      }
    } catch {
      return {}
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-balance-panel/balance',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('allow', 'GET')
        res.end()
        return
      }
      let payload
      let priced = false
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const provider = url.searchParams.get('provider') ?? undefined
        const model = url.searchParams.get('model') ?? undefined
        // `fresh=1` skips the cache window: the strip asks for it right after a
        // turn settles, when spend and balance must describe the same instant.
        const fresh = url.searchParams.get('fresh') === '1'
        const named = provider !== undefined || model !== undefined
        const selection = named ? { provider, model } : defaultSelection()
        const source = resolveSource(sourceList, selection.provider, selection.model)
          ?? (named ? undefined : fallbackSource)
        // Peak/off-peak hints belong only to rate cards that actually swing
        // with the clock; flat-rate models show no such hint.
        const resolvedRates = resolveRates(selection.model ?? '', customRates)
        const peakValley = ((resolvedRates.rates.peakFactor) ?? 1) > 1
        // An unpriced model has no known rate card, so the strip withholds the
        // balance beside it rather than pairing a guess with a live figure.
        priced = resolvedRates.matched
        if (url.searchParams.get('all') === '1') {
          // One call answers every account, so the browser prefetches all of
          // them and switches accounts locally with no loading state. Every
          // entry keeps its source identity even when its own read failed.
          const accounts = await Promise.all(sourceList.map(async entry => {
            const result = await balanceFor(entry, fresh).catch(() => ({ ok: false, code: 'upstream' }))
            return {
              ...result,
              source: result.source ?? { id: entry.id, label: entry.label ?? entry.id, kind: entry.kind },
            }
          }))
          payload = {
            ok: true,
            current: source?.id ?? null,
            peakValley,
            sources: sourceList.map(entry => ({
              id: entry.id,
              provider: entry.provider ?? '',
              model: entry.model ?? '',
              label: entry.label ?? entry.id,
              kind: entry.kind,
            })),
            accounts,
          }
        } else if (source === undefined) {
          payload = { ok: false, code: 'unsupported', provider: selection.provider ?? selection.model ?? '' }
        } else {
          payload = await balanceFor(source, fresh)
          if (payload.ok === true) payload = { ...payload, peakValley }
        }
      } catch {
        payload = { ok: false, code: 'upstream' }
      }
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({
        ...payload,
        priced,
        projection: projectionStatus,
        ...(foldFailures > 0 ? { projectionFoldFailures: foldFailures } : {}),
      }))
    },
  }), 'dsh-balance-panel: GET /dsh-balance-panel/balance')

  /**
   * Custom model rate cards from the row's `config.rates`: entries whose
   * `match` occurs (case-insensitive) in the model name win over the built-in
   * DeepSeek cards. Values are CNY per 1M tokens at off-peak; peak doubles.
   */
  const customRates = Array.isArray(cfg.rates)
    ? cfg.rates
        .filter(entry => entry && typeof entry.match === 'string' && entry.match.length > 0
          && [entry.hit, entry.miss, entry.out].every(value => Number.isFinite(Number(value))))
        .map(entry => ({
          match: entry.match,
          hit: Number(entry.hit),
          miss: Number(entry.miss),
          write: Number.isFinite(Number(entry.write)) ? Number(entry.write) : Number(entry.miss),
          out: Number(entry.out),
          peakFactor: Number.isFinite(Number(entry.peakFactor)) ? Number(entry.peakFactor) : 1,
        }))
    : []

  /** The spend projection rides the session-projection drive when present. */
  const sessionProjections = ctx.get('sessionProjections')
  let projectionStatus = sessionProjections === undefined ? 'missing' : 'pending'
  if (sessionProjections !== undefined) {
    ctx.effect(() => {
      let live = true
      let handle
      void sessionProjections.register(balanceCostProjection(customRates)).then(registered => {
        projectionStatus = 'ok'
        if (!live) {
          if (typeof registered === 'function') registered()
          else registered?.dispose?.()
          return
        }
        handle = registered
      }, error => {
        projectionStatus = `failed: ${error?.message ?? String(error)}`
        console.error('[dsh-balance-panel] balanceCost projection registration failed:', error)
      })
      return () => {
        live = false
        if (typeof handle === 'function') handle()
        else handle?.dispose?.()
      }
    }, 'dsh-balance-panel: balanceCost projection')
  } else {
    console.error('[dsh-balance-panel] sessionProjections service missing; spend tracking disabled')
  }

  /**
   * Day ledgers already read per session, for sessions that are NOT attached to
   * this process. A cold log cannot gain events while it stays cold, so its day
   * figure stays valid until the session goes live again (at which point every
   * read is fresh anyway). This is what keeps the 7-day fold from re-reading
   * every stored conversation on each dialog open.
   */
  const coldDays = new Map()

  /** The day ledger a projection observation carries, if the unit priced it. */
  const observationDays = observation => {
    const days = observation?.projections?.values?.balanceCost?.days
    return days !== null && typeof days === 'object' ? days : {}
  }

  /**
   * Fold today's (and the last 7 days') spend across every conversation.
   *
   * The strip prices one conversation, so an account-wide figure has to come
   * from the whole corpus: each session's own `balanceCost` day ledger — the
   * very fold that prices the strip — is read through `sessionQuery`'s
   * observations, which answer live and cold sessions identically (a cold read
   * restores the projection cache and replays only the tail).
   *
   * Only conversations that could have spent inside the window are visited:
   * a stored session that was neither created nor prompted since is skipped
   * entirely. `sessionController.list()` supplies the last-activity stamp from
   * projection-cache rows without reading a single log; the session headers
   * supply `createdAt`, and every attached session is always visited.
   *
   * @returns the day rows oldest-first plus today's total, or a typed refusal.
   */
  const aggregateDays = async () => {
    const sessionQuery = ctx.get('sessionQuery')
    if (sessionQuery === undefined) return { ok: false, code: 'unsupported' }
    if (projectionStatus !== 'ok') {
      return { ok: false, code: projectionStatus === 'pending' ? 'projection-pending' : 'projection-failed' }
    }
    const now = Date.now()
    const today = beijingDateKey(now)
    // Beijing days end at a fixed offset, so plain day arithmetic is exact here.
    const window = Array.from({ length: DAY_WINDOW }, (_, index) =>
      beijingDateKey(now - (DAY_WINDOW - 1 - index) * 86400000))
    const windowStart = Date.parse(`${window[0]}T00:00:00+08:00`)

    // Last activity per session: prompt time from the persisted list metadata,
    // floored by the creation time. Cheap — headers and cache rows only.
    const touched = new Map()
    try {
      const listed = await ctx.get('sessionController')?.list?.({})
      for (const item of Array.isArray(listed?.items) ? listed.items : []) {
        if (item?.sessionId != null) touched.set(String(item.sessionId), Number(item.updatedAt) || 0)
      }
    } catch {
      // A listing failure only widens the window to "created in the window".
    }
    // Attached sessions are always visited, and their liveness is what makes a
    // cached cold figure safe to reuse.
    const sessions = ctx.get('sessions')
    const liveIds = new Set()
    let canProbeLive = false
    try {
      const attached = sessions?.list?.()
      canProbeLive = Array.isArray(attached)
      for (const session of attached ?? []) liveIds.add(String(session.id))
    } catch {
      // Without the session registry every visit is a full observation instead.
    }

    let records
    try {
      records = await sessionQuery.listSessions()
    } catch {
      return { ok: false, code: 'upstream' }
    }
    const candidates = records.filter(record => {
      const id = String(record.header.id)
      if (liveIds.has(id)) return true
      const activity = Math.max(Number(record.header.createdAt) || 0, touched.get(id) ?? 0)
      return activity >= windowStart
    })

    const failed = []
    const ledgers = []
    let cursor = 0
    const visit = async () => {
      while (cursor < candidates.length) {
        const record = candidates[cursor++]
        const id = String(record.header.id)
        // A cold session cannot have appended since it was read, so its cached
        // ledger stands. Only a session this process can see attached is re-read.
        const cached = coldDays.get(id)
        if (cached !== undefined && canProbeLive && !liveIds.has(id)) {
          ledgers.push(cached)
          continue
        }
        let observation
        try {
          observation = await sessionQuery.observeSession(id, { projectionMode: 'all' })
        } catch {
          failed.push(id)
          continue
        }
        try {
          const days = observationDays(observation)
          if (observation.source === 'prepared') coldDays.set(id, days)
          ledgers.push(days)
        } finally {
          try {
            observation?.[Symbol.dispose]?.()
          } catch {
            // A lease that refuses disposal must not lose collected figures.
          }
        }
      }
    }
    // Bounded concurrency: cold reads decompress a log each, and a dialog open
    // should not saturate the Host's storage while the user is still typing.
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, visit))

    // A partial fold is still useful, but a fold that read nothing at all must
    // not masquerade as "spent nothing today".
    if (failed.length > 0 && failed.length === candidates.length) return { ok: false, code: 'upstream' }

    const totals = new Map(window.map(date => [date, 0]))
    let activeSessions = 0
    for (const days of ledgers) {
      for (const date of window) {
        const value = Number(days[date]) || 0
        if (value > 0) totals.set(date, round6(totals.get(date) + value))
      }
      if ((Number(days[today]) || 0) > 0) activeSessions += 1
    }
    return {
      ok: true,
      today,
      todayCNY: totals.get(today),
      days: window.map(date => ({ date, costCNY: totals.get(date) })),
      sessions: activeSessions,
      scanned: candidates.length,
      ...(failed.length > 0 ? { failed: failed.length } : {}),
      fetchedAt: new Date(now).toISOString(),
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-balance-panel/today',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('allow', 'GET')
        res.end()
        return
      }
      let payload
      try {
        payload = await aggregateDays()
      } catch {
        payload = { ok: false, code: 'upstream' }
      }
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({
        ...payload,
        projection: projectionStatus,
        ...(foldFailures > 0 ? { projectionFoldFailures: foldFailures } : {}),
      }))
    },
  }), 'dsh-balance-panel: GET /dsh-balance-panel/today')
}
