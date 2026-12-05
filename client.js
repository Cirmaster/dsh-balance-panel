/**
 * Client half of the DeepSeek balance strip: one muted line in the composer
 * toolbar's own style — this conversation's spend, the account balance, and
 * the current pricing period — with zero clicks to read. Clicking opens a
 * small dialog (the Token-usage pill's interaction) with the spend
 * breakdown; nothing lives in the sidebar.
 *
 * The per-conversation spend rides the durable `balanceCost` session
 * projection through the dock face's `useProjection` hook, so the figure is
 * exactly this session's and switches with the conversation. The account
 * balance polls the Host's trusted route; both queries are free account
 * lookups that never spend balance.
 *
 * The dialog additionally folds the account-wide day figure (today plus a
 * 7-day trend) from the Host's `/dsh-balance-panel/today` route, and only
 * while it is open: the strip above the composer keeps speaking about this
 * conversation alone.
 */
window.__ModuleLoader__.load({
  id: '@cirmaster/dsh-balance-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /** Portals keep the dialog out of the toolbar's stacking context; degrade to inline if absent. */
    let createPortal
    try {
      createPortal = require('react-dom').createPortal
    } catch {
      createPortal = null
    }

    /** This package's copy namespace. */
    const NS = 'balancePanel'
    /** The panel's refresh cadence; the Host caches upstream queries. */
    const REFRESH_MS = 60000
    /**
     * Quiet period after a settled request before re-reading the balance: long
     * enough to coalesce a turn's rapid step chain, short enough that the
     * snapshot still describes the moment the turn ended.
     */
    const SETTLE_MS = 2500

    /** Baseline dictionaries; the active language switches rendered copy live. */
    const STRINGS = {
      en: {
        'strip.session': 'Session',
        'strip.balance': 'Balance',
        'strip.plan': 'plan',
        'strip.tooltip': 'Click for details.',
        'strip.loading': 'Loading…',
        'popup.title': 'This conversation',
        'popup.balance': 'Account balance',
        'popup.account': 'Account',
        'balance.cash': 'Cash',
        'balance.gift': 'Bonus',
        'balance.frozen': 'Frozen',
        'balance.credit': 'Credit available',
        'plan.code': 'Plan',
        'plan.period': 'Period ends',
        'plan.total': 'Total',
        'plan.used': 'Used',
        'plan.left': 'Left',
        'popup.period': 'Billing period',
        'popup.today': 'Today',
        'popup.trend7': 'Last 7 days',
        'popup.todayLoading': 'Folding today’s spend…',
        'popup.todayFailed': 'Today’s spend is unavailable right now.',
        'popup.todayUnsupported': 'This deployment has no session-query service, so the day total cannot be folded.',
        'popup.unknownModel': 'Unknown model',
        'popup.unmatched': 'Not in the rate table — priced by the nearest card:',
        'popup.method': 'Priced at each request’s model rate card (DeepSeek cards swing with peak/off-peak).',
        'popup.free': 'Balance queries are free.',
        'popup.costPending': 'Spend tracking is loading; give it a moment.',
        'popup.costRestart': 'Spend tracking needs a restart: fully quit and reopen DeepSeek Harness.',
        'popup.costFailed': 'Spend projection registration failed:',
        'pricing.peak': 'Peak hours',
        'pricing.offpeak': 'Off-peak (half price)',
        'pricing.peak.tag': 'peak',
        'pricing.offpeak.tag': 'off',
        'balance.topped': 'top-up',
        'balance.granted': 'granted',
        'state.loading': 'Loading balance…',
        'state.missing-key': 'No API key configured',
        'state.missing-key.hint': 'Set the API key in Settings → Models, or the DEEPSEEK_API_KEY environment variable, then refresh.',
        'state.invalid-key': 'The API key was refused',
        'state.invalid-key.hint': 'Check the API key in Settings → Models, then refresh.',
        'state.unauthenticated': 'Not authenticated with this Harness',
        'state.unauthenticated.hint': 'Sign in to DeepSeek Harness in this browser, then refresh.',
        'state.timeout': 'Balance query timed out',
        'state.timeout.hint': 'The DeepSeek API responded too slowly; it usually recovers on the next refresh.',
        'state.network': 'Cannot reach the network',
        'state.network.hint': 'Check the network connection, then refresh.',
        'state.rate-limited': 'Too many balance queries',
        'state.rate-limited.hint': 'The DeepSeek API is rate-limiting; wait a moment, then refresh.',
        'state.unavailable': 'Balance service temporarily unavailable',
        'state.unavailable.hint': 'The DeepSeek API failed once; it usually recovers on the next refresh.',
        'state.error': 'Cannot reach the balance service',
        'state.error.hint': 'Check the network connection, then refresh.',
        'state.unsupported': 'No balance API for this channel',
        'state.unsupported.hint': 'This model’s provider has no balance-query endpoint, so its balance cannot be shown.',
      },
      zh: {
        'strip.session': '会话',
        'strip.balance': '余额',
        'strip.plan': '套餐',
        'strip.tooltip': '点击查看明细。',
        'strip.loading': '加载中…',
        'popup.title': '本会话消费',
        'popup.balance': '账户余额',
        'popup.account': '当前账户',
        'balance.cash': '现金',
        'balance.gift': '赠金',
        'balance.frozen': '冻结',
        'balance.credit': '可用授信',
        'plan.code': '套餐',
        'plan.period': '有效期至',
        'plan.total': '总量',
        'plan.used': '已用',
        'plan.left': '剩余',
        'popup.period': '计价时段',
        'popup.today': '今日消费',
        'popup.trend7': '最近 7 天',
        'popup.todayLoading': '正在汇总今日消费…',
        'popup.todayFailed': '今日消费暂时取不到。',
        'popup.todayUnsupported': '当前部署没有会话查询服务，无法汇总今日消费。',
        'popup.unknownModel': '未知模型',
        'popup.unmatched': '以下模型未在价目表中，按最接近档估算：',
        'popup.method': '按各次请求发生时的模型价目计费（DeepSeek 系随峰谷浮动）。',
        'popup.free': '查询余额免费。',
        'popup.costPending': '消费统计加载中，稍候即出。',
        'popup.costRestart': '消费统计需要重启生效：请完全退出并重启 DeepSeek Harness。',
        'popup.costFailed': '消费投影注册失败：',
        'pricing.peak': '高峰时段',
        'pricing.offpeak': '空闲时段（半价）',
        'pricing.peak.tag': '峰',
        'pricing.offpeak.tag': '空',
        'balance.topped': '充值',
        'balance.granted': '赠送',
        'state.loading': '正在加载余额…',
        'state.missing-key': '未配置 API Key',
        'state.missing-key.hint': '请在 设置 → 模型 中配置 API Key（或环境变量 DEEPSEEK_API_KEY），然后点击刷新。',
        'state.invalid-key': 'API Key 被拒绝',
        'state.invalid-key.hint': '请检查 设置 → 模型 中的 API Key，然后点击刷新。',
        'state.unauthenticated': '未通过浏览器认证',
        'state.unauthenticated.hint': '请在浏览器中登录 DeepSeek Harness，然后点击刷新。',
        'state.timeout': '余额查询超时',
        'state.timeout.hint': 'DeepSeek 接口响应过慢，通常下一次刷新会自动恢复。',
        'state.network': '网络无法连接',
        'state.network.hint': '请检查网络连接后点击刷新。',
        'state.rate-limited': '余额查询过于频繁',
        'state.rate-limited.hint': 'DeepSeek 接口正在限流，请稍后刷新。',
        'state.unavailable': '余额服务暂时不可用',
        'state.unavailable.hint': 'DeepSeek 接口临时出错，通常下一次刷新会自动恢复。',
        'state.error': '无法连接余额服务',
        'state.error.hint': '请检查网络连接后点击刷新。',
        'state.unsupported': '该渠道暂无余额接口',
        'state.unsupported.hint': '此模型的提供渠道没有余额查询接口，无法显示其余额。',
      },
    }

    /** Namespace-bound translate, assigned when the plugin applies. */
    let t = key => key

    /** Theme tokens with fallbacks so a renamed token degrades, never breaks. */
    const ERROR = 'var(--dsw-alias-state-error-primary, #d5453e)'

    /**
     * Component-local styles rendered as a React element, so unmounting
     * removes them. The strip stays in the toolbar's visual language; the
     * dialog mirrors the shipped statistics dialog's skin token for token.
     */
    const CSS = [
      // The strip copies the shipped statistics pill (ui-chat's
      // StatsPills.module.css) declaration for declaration — same font size,
      // line box, tertiary colour, radius, padding and hover fill — so it
      // reads as one more toolbar reading instead of a louder neighbour.
      '.dsh-balance-strip{box-sizing:border-box;max-width:100%;display:inline-flex;',
      'align-items:center;gap:6px;padding:1px 8px;border:0;border-radius:999px;',
      'background:0 0;color:var(--dsw-alias-label-tertiary, inherit);font:inherit;',
      'font-size:calc(var(--dsh-content-font-size-secondary, 13px) - 1px);',
      'font-variant-numeric:tabular-nums;',
      'line-height:calc(20px + var(--dsh-content-font-delta-secondary, 0px));',
      'white-space:nowrap;cursor:pointer;min-width:0}',
      '.dsh-balance-strip svg{flex:none;width:14px;height:14px}',
      '.dsh-balance-strip span{min-width:0;overflow:hidden;text-overflow:ellipsis}',
      '.dsh-balance-strip:hover,.dsh-balance-strip[aria-expanded=true]{',
      'background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}',
      '.dsh-balance-strip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary, #4176e6);outline-offset:1px}',
      '.dsh-balance-popup{box-sizing:border-box;position:fixed;z-index:1100;',
      // Fixed, and deliberately narrow: the note paragraph is one long line, so a
      // max-content dialog always measured up to its cap (~440px) and read as a
      // panel rather than a popover. Long model/channel names wrap instead.
      'width:min(320px, calc(100vw - 24px));',
      'max-height:calc(100dvh - 24px);overflow-x:hidden;overflow-y:auto;padding:16px;',
      'border:0;border-radius:var(--dsw-radius-lg, 12px);background:var(--dsw-specific-menu, #26282c);',
      'backdrop-filter:var(--dsw-menu-backdrop-filter, none);',
      'box-shadow:var(--dsw-elevation-prominent, 0 8px 28px rgba(0,0,0,.32));',
      'font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary, inherit);cursor:default}',
      '.dsh-balance-popup .title{display:flex;justify-content:space-between;gap:16px;margin-bottom:0;',
      'color:var(--dsw-alias-label-primary, inherit);font-weight:500}',
      '.dsh-balance-popup .tlabel{align-items:center;gap:6px;min-width:0;display:inline-flex}',
      '.dsh-balance-popup .tlabel svg{flex:none;width:14px;height:14px}',
      '.dsh-balance-popup .v{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}',
      // The hairline needs the same breathing room above as below: with a
      // bottom-only margin it sat right on the last row's baseline.
      '.dsh-balance-popup .rule{margin:10px 0;border-top:0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))}',
      '.dsh-balance-popup .rows{display:grid;grid-template-columns:minmax(76px, auto) minmax(0, 1fr);gap:6px 16px}',
      '.dsh-balance-popup .rows + .rows{margin-top:10px}',
      '.dsh-balance-popup .rows .v{justify-self:end;text-align:right}',
      '.dsh-balance-popup .note{opacity:.75;margin-top:10px;white-space:normal;overflow-wrap:anywhere}',
      '.dsh-balance-popup .warn{color:var(--dsw-alias-state-warn-primary, #c98a1a);margin-top:10px;',
      'white-space:normal;overflow-wrap:anywhere}',
      // Seven thin bars, right-aligned to the newest day: the trend is a
      // glanceable shape, not a chart, so it borrows the dialog's own text
      // colour and gives today the toolbar's brand accent.
      '.dsh-balance-popup .days{display:flex;align-items:flex-end;gap:4px;margin-top:8px}',
      '.dsh-balance-popup .day{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px}',
      '.dsh-balance-popup .bar{width:100%;max-width:24px;border-radius:3px 3px 0 0;',
      'background:var(--dsw-alias-label-tertiary, rgba(127,127,127,.4))}',
      '.dsh-balance-popup .day.today .bar{background:var(--dsw-alias-brand-primary, #4176e6)}',
      '.dsh-balance-popup .dlabel{font-size:10px;line-height:12px;opacity:.65;font-variant-numeric:tabular-nums}',
    ].join('')

    /** The shipped statistics dialog's placement constants: viewport margin, trigger gap. */
    const PANEL_MARGIN = 12
    const PANEL_GAP = 8
    /**
     * Unplaced portal panel: laid out but invisible, so the first clamp
     * measures the dialog's real width and height instead of guessing.
     */
    const MEASURE_STYLE = { visibility: 'hidden', left: 0, top: 0 }

    /**
     * Keep the portaled dialog anchored to the strip, the way the shipped
     * statistics dialog does: a fixed-position panel computed from the
     * trigger's viewport rect goes stale the moment the window resizes or
     * anything scrolls, so the seat is re-measured on `resize`, on scroll in
     * the capture phase (nested scrollers included), and whenever the panel
     * itself changes size while open. Placement prefers above the strip and
     * falls back below it when the headroom is gone; the result is clamped
     * inside the viewport, so shrinking the window pulls the dialog back in
     * rather than leaving it hanging off-screen.
     * @param options - the open state, the trigger and panel refs, gap, margin.
     * @returns `left`/`top` for the panel, or null before the first measure.
     */
    function useAnchoredSeat({ open, anchorRef, panelRef, gap = PANEL_GAP, margin = PANEL_MARGIN }) {
      const [position, setPosition] = React.useState(null)
      React.useLayoutEffect(() => {
        if (!open) {
          setPosition(null)
          return undefined
        }
        const place = () => {
          const rect = anchorRef.current?.getBoundingClientRect()
          if (rect === undefined) return
          const panel = panelRef.current
          const width = panel?.offsetWidth ?? 0
          const height = panel?.offsetHeight ?? 0
          // Below the strip only when the measured panel cannot fit above it.
          const above = height === 0 ? rect.top > 280 : rect.top - gap - height >= margin
          let left = rect.left
          let top = above ? rect.top - gap - height : rect.bottom + gap
          if (width > 0) left = Math.min(Math.max(left, margin), window.innerWidth - width - margin)
          if (height > 0) top = Math.min(Math.max(top, margin), window.innerHeight - height - margin)
          setPosition({ left, top })
        }
        place()
        window.addEventListener('scroll', place, true)
        window.addEventListener('resize', place)
        const panel = panelRef.current
        let observer = null
        if (typeof ResizeObserver !== 'undefined' && panel !== null) {
          observer = new ResizeObserver(place)
          observer.observe(panel)
        }
        return () => {
          observer?.disconnect()
          window.removeEventListener('scroll', place, true)
          window.removeEventListener('resize', place)
        }
      }, [open, anchorRef, panelRef, gap, margin])
      return position
    }

    /**
     * The muted outline coin, drawn in currentColor like its toolbar neighbours.
     * The ¥ is Lucide's `japanese-yen` glyph (ISC) scaled by 0.47 into the
     * shipped icon set's 16-unit grid, inside a rim of r=6 (2–14) with the same
     * 1px stroke as the icons beside it. 0.47 is the largest scale whose arm
     * tips still clear the rim's inner edge (10s <= 5.5): a hand-drawn ¥ before
     * this had short arms and a squashed body, which read as a warped glyph.
     */
    function CoinGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true,
        style: { display: 'block', flex: 'none' },
      },
        h('circle', { cx: 8, cy: 8, r: 6, stroke: 'currentColor', strokeWidth: 1 }),
        h('path', {
          d: 'M10.82 4.24 L8 8 L5.18 4.24 M8 8 V11.76 M5.88 8.47 H10.12 M5.88 10.35 H10.12',
          stroke: 'currentColor', strokeWidth: 1,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    /**
     * DeepSeek peak/off-peak billing, per the official pricing page: peak is
     * Beijing-time weekdays 09:00–12:00 and 14:00–18:00 (excluding Chinese
     * public holidays, which this plugin does not track); every other hour —
     * nights, weekends, holidays — is off-peak at half the peak rate.
     */
    const BEIJING_OFFSET_MS = 8 * 3600 * 1000
    const PEAK_WINDOWS = [[540, 720], [840, 1080]]

    /** The current pricing period: 'peak' | 'offpeak'. */
    function pricingPeriod(now = new Date()) {
      const b = new Date(now.getTime() + BEIJING_OFFSET_MS)
      if (b.getUTCDay() < 1 || b.getUTCDay() > 5) return 'offpeak'
      const minute = b.getUTCHours() * 60 + b.getUTCMinutes()
      return PEAK_WINDOWS.some(([from, to]) => minute >= from && minute < to) ? 'peak' : 'offpeak'
    }

    /**
     * Format one amount with the account currency; raw text stays the fallback.
     * Amounts under one unit keep three decimals: a balance of ¥0.993 rounded to
     * ¥0.99 hides exactly the part that matters when the account runs low.
     */
    function formatAmount(currency, raw) {
      if (currency === 'CNY' || currency === 'USD') {
        const n = Number(raw)
        if (Number.isFinite(n)) {
          const digits = Math.abs(n) < 1 ? 3 : 2
          try {
            return new Intl.NumberFormat(undefined, {
              style: 'currency', currency,
              minimumFractionDigits: digits, maximumFractionDigits: digits,
            }).format(n)
          } catch {
            // Fall back to the plain rendering below.
          }
        }
      }
      return (currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : '') + raw
    }

    /**
     * Round one amount up to `digits` decimals. Displayed costs are a ceiling,
     * so the strip never claims less was spent than the ledger recorded. The
     * epsilon absorbs binary float noise (0.07 * 100 === 7.000000000000001)
     * that would otherwise push an exact value up a whole unit.
     */
    function ceilTo(n, digits) {
      const factor = 10 ** digits
      return Math.ceil(n * factor - 1e-9) / factor
    }

    /** CNY money text, rounded up: extra decimals below one fen keep small spends visible. */
    function formatCost(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      if (n <= 0) return '¥0.0000'
      return `¥${(n < 0.01 ? ceilTo(n, 4) : ceilTo(n, 2)).toFixed(n < 0.01 ? 4 : 2)}`
    }

    /** Grouped token/credit count. */
    function formatTokens(value) {
      const n = Number(value)
      return Number.isFinite(n) ? new Intl.NumberFormat().format(n) : '—'
    }

    /**
     * One read of the account-wide day figure: today's spend, the last 7
     * Beijing days, and how many conversations contributed. The Host folds it
     * from every session's own `balanceCost` day ledger, so no log ever leaves
     * the machine and the number cannot disagree with the per-conversation one.
     */
    async function fetchToday() {
      try {
        const res = await fetch('/dsh-balance-panel/today', { headers: { accept: 'application/json' } })
        if (res.status === 401 || res.status === 403) return { status: 'unauthenticated' }
        if (!res.ok) return { status: 'unavailable' }
        const type = res.headers.get('content-type') || ''
        if (!type.includes('json')) return { status: 'error' }
        let body
        try {
          body = await res.json()
        } catch {
          return { status: 'error' }
        }
        if (body && body.ok === true && Array.isArray(body.days)) return { status: 'ok', body }
        const code = body?.code
        return {
          status: code === 'unsupported' || code === 'projection-pending' || code === 'projection-failed'
            ? code
            : 'unavailable',
        }
      } catch {
        return { status: 'error' }
      }
    }

    /**
     * One read of EVERY account's balance plus the source table: the strip
     * resolves its account locally from this prefetched picture, so a model
     * switch changes the displayed balance with no loading state at all.
     */
    async function fetchAccounts(provider, model, fresh = false) {
      try {
        const query = new URLSearchParams({ all: '1' })
        if (provider) query.set('provider', provider)
        if (model) query.set('model', model)
        // A fresh read bypasses the Host's cache window, so a just-finished
        // turn's spend and the upstream balance share one instant.
        if (fresh) query.set('fresh', '1')
        const res = await fetch(`/dsh-balance-panel/balance?${query}`, { headers: { accept: 'application/json' } })
        if (res.status === 401 || res.status === 403) return { status: 'unauthenticated' }
        if (!res.ok) return { status: 'unavailable' }
        const type = res.headers.get('content-type') || ''
        if (!type.includes('json')) return { status: 'error' }
        let body
        try {
          body = await res.json()
        } catch {
          return { status: 'error' }
        }
        if (body && body.ok === true) return { status: 'ok', body }
        const code = body?.code
        return {
          status: code === 'missing-key' || code === 'invalid-key' || code === 'timeout'
            || code === 'network' || code === 'rate-limited' || code === 'unsupported' ? code : 'unavailable',
        }
      } catch {
        return { status: 'error' }
      }
    }

    /** The account id a provider/model route bills against (mirrors the Host resolver). */
    function resolveAccountId(sources, provider, model) {
      const route = String(provider ?? '').toLowerCase()
      const name = String(model ?? '').toLowerCase()
      let best
      for (const source of sources) {
        const needle = String(source.provider ?? '').toLowerCase()
        if (needle.length === 0 || !route.includes(needle)) continue
        if (best === undefined || needle.length > String(best.provider ?? '').toLowerCase().length) best = source
      }
      if (best !== undefined) return best.id
      for (const source of sources) {
        const needle = String(source.model ?? '').toLowerCase()
        if (needle.length > 0 && name.includes(needle)) return source.id
      }
      return null
    }

    /** Dialog row cells: a label and its right-aligned reading. */
    function Row({ label, value }) {
      return h(React.Fragment, null,
        h('span', null, label),
        h('span', { className: 'v' }, value),
      )
    }

    /**
     * The mini trend: one bar per Beijing day, oldest first, heights scaled to
     * the week's own peak (not a fixed scale) so a light day stays readable next
     * to a heavy one. Today is accented; each bar carries its exact figure in
     * the native tooltip, so the shape never has to be the only answer.
     */
    function DayTrend({ days, label }) {
      const rows = Array.isArray(days) ? days : []
      if (rows.length === 0) return null
      const values = rows.map(day => Math.max(0, Number(day?.costCNY) || 0))
      const peak = Math.max(0, ...values)
      return h('div', { className: 'days', role: 'img', 'aria-label': label },
        rows.map((day, index) => {
          const date = String(day?.date ?? '')
          // A zero day still draws a hairline, so the week reads as one row of
          // days rather than a bar chart with holes in it.
          const height = peak > 0 ? Math.max(2, Math.round((values[index] / peak) * 26)) : 2
          return h('div', {
            key: date || index,
            className: index === rows.length - 1 ? 'day today' : 'day',
            title: date.length === 10 ? `${date} · ${formatCost(values[index])}` : formatCost(values[index]),
          },
            h('div', { className: 'bar', style: { height: `${height}px` } }),
            h('span', { className: 'dlabel' },
              date.length === 10 ? `${date.slice(5, 7)}/${date.slice(8, 10)}` : date),
          )
        }),
      )
    }

    /**
     * The always-visible strip below the composer plus its click-open dialog:
     * this conversation's spend, the account balance, and the billing period.
     */
    function BalanceStrip(props) {
      const [balance, setBalance] = React.useState({ status: 'loading', body: null })
      /**
       * The account-wide day figure. It is fetched only while the dialog is
       * open: the strip deliberately shows this conversation alone, so folding
       * every conversation's day ledger is a click-time cost, not a poll.
       */
      const [today, setToday] = React.useState({ status: 'idle', body: null })
      const [open, setOpen] = React.useState(false)
      const buttonRef = React.useRef(null)
      const popupRef = React.useRef(null)
      /** Viewport-clamped seat; re-measured on resize, scroll, and panel growth. */
      const place = useAnchoredSeat({ open, anchorRef: buttonRef, panelRef: popupRef })

      /** The session-bound projection face the dock passes to every entry. */
      const useProjection = props && typeof props.useProjection === 'function' ? props.useProjection : null
      const cost = useProjection ? useProjection('balanceCost') : undefined
      /** The session's CURRENT model choice (a switch counts before its first request). */
      const selection = useProjection ? useProjection('modelSelection') : undefined

      /**
       * The account the strip follows: the live selection first, then the
       * model of the last billed request, else the Host's default route.
       */
      const chosen = selection?.next ?? selection?.lastUsed
      const provider = chosen?.provider ?? cost?.provider ?? ''
      const model = chosen?.model ?? cost?.model ?? ''

      /** Only the newest read may publish; older in-flight reads are dropped. */
      const genRef = React.useRef(0)
      const load = React.useCallback(async (fresh = false) => {
        const generation = ++genRef.current
        const next = await fetchAccounts(provider, model, fresh)
        if (generation !== genRef.current) return
        setBalance(prev => (next.status === 'ok'
          ? { status: 'ok', body: next.body }
          : prev.body !== null
            ? prev // Failures stay quiet: the last good picture stands.
            : { status: next.status, body: null }))
      }, [provider, model])

      React.useEffect(() => {
        let alive = true
        const tick = () => { if (alive) void load() }
        tick()
        const timer = setInterval(tick, REFRESH_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [load])

      /** Only the newest day read may publish; older in-flight reads are dropped. */
      const todayGen = React.useRef(0)
      const loadToday = React.useCallback(async () => {
        const generation = ++todayGen.current
        const next = await fetchToday()
        if (generation !== todayGen.current) return
        setToday(prev => (next.status === 'ok'
          ? next
          : prev.body !== null
            ? prev // A later failure keeps the last folded week on screen.
            : next))
      }, [])

      /** Read the day figure when the dialog opens, then keep it current while it stays open. */
      React.useEffect(() => {
        if (!open) return undefined
        let alive = true
        void loadToday()
        const timer = setInterval(() => { if (alive) void loadToday() }, REFRESH_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [open, loadToday])

      /**
       * The spend projection moves only when a request settles, so a change
       * means this conversation just spent. Re-read the balance once the burst
       * of steps goes quiet: the strip then shows a same-moment pair instead of
       * lending the balance a stale figure from before the turn.
       */
      const settledCost = cost?.costCNY
      const settledRef = React.useRef(settledCost)
      React.useEffect(() => {
        if (settledCost === settledRef.current) return undefined
        settledRef.current = settledCost
        const timer = setTimeout(() => { void load(true) }, SETTLE_MS)
        return () => clearTimeout(timer)
      }, [settledCost, load])

      /** The day figure settles with the same quiet period while the dialog is open. */
      React.useEffect(() => {
        if (!open) return undefined
        const timer = setTimeout(() => { void loadToday() }, SETTLE_MS)
        return () => clearTimeout(timer)
      }, [open, settledCost, loadToday])

      /** Open the dialog; the seat measures itself once the panel is mounted. */
      const openDialog = React.useCallback(() => {
        setOpen(true)
      }, [])

      /** Escape or an outside press closes the dialog, like the dock's own. */
      React.useEffect(() => {
        if (!open) return undefined
        const onKey = event => {
          if (event.key === 'Escape') setOpen(false)
        }
        const onDown = event => {
          if (popupRef.current?.contains(event.target) === true) return
          if (buttonRef.current?.contains(event.target) === true) return
          setOpen(false)
        }
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onDown)
        return () => {
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onDown)
        }
      }, [open])

      const period = pricingPeriod()
      const periodTag = t(period === 'peak' ? 'pricing.peak.tag' : 'pricing.offpeak.tag')

      const body = balance.body
      const sourcesMeta = body?.sources ?? []
      const currentId = body !== null
        ? (resolveAccountId(sourcesMeta, provider, model) ?? body.current ?? null)
        : null
      const account = body !== null && currentId !== null
        ? body.accounts.find(entry => entry?.source?.id === currentId)
        : undefined
      const source = account?.source
      const kind = source?.kind
      const summary = account !== undefined && account.ok === true ? account.summary : undefined
      /** Only rate cards that swing with the clock earn a peak/off-peak hint. */
      const peakValley = body?.peakValley === true

      // The strip stays short: the session's spend, then the account's balance,
      // then — only when the rate card actually swings with the clock — the
      // period tag. The account label is deliberately absent: the balance
      // already follows the model you picked, so naming that model here would
      // only repeat the selector.
      let balanceText
      let tone
      if (summary !== undefined) {
        balanceText = kind === 'mimo-plan'
          ? formatTokens(summary.leftCredits)
          : formatAmount(summary.currency || 'CNY', summary.total)
        if (account.is_available !== true) tone = ERROR
      }

      const costReady = cost !== undefined && cost !== null && Number.isFinite(cost.costCNY)
      /**
       * A balance earns its place only when this model's channel really has one:
       * a model with no rate card (unpriced, so its account is a guess) or a
       * channel without a live balance route leaves the strip with the spend
       * alone, never a placeholder dash.
       */
      const balanceVisible = balanceText !== undefined && body?.priced !== false

      const segments = []
      if (costReady) segments.push(`${t('strip.session')} ${formatCost(cost.costCNY)}`)
      if (balanceVisible) {
        const accountWord = kind === 'mimo-plan' ? t('strip.plan') : t('strip.balance')
        segments.push(`${accountWord} ${balanceText}`)
        if (peakValley) segments.push(periodTag)
      }
      const stripText = segments.length > 0 ? segments.join(' · ') : '—'

      const tooltip = balance.body === null && balance.status !== 'loading'
        ? t(`state.${balance.status}.hint`)
        : t('strip.tooltip')

      /** Why the spend figure is missing, tied to the Host's registration status. */
      const projection = body?.projection
      const costHint = costReady
        ? null
        : projection === undefined
          ? t('popup.costRestart')
          : projection === 'ok' || projection === 'pending'
            ? t('popup.costPending')
            : `${t('popup.costFailed')} ${String(projection)}`

      /**
       * The account-wide day figure for the dialog: today's total, the week's
       * total, and the trend. It only ever supplements the session figure — the
       * strip above the composer keeps showing this conversation alone.
       */
      const todayBody = today.body
      const todayReady = today.status === 'ok' && todayBody !== null
      const weekTotal = todayReady
        ? todayBody.days.reduce((sum, day) => sum + (Number(day?.costCNY) || 0), 0)
        : 0
      const todayHint = today.status === 'ok'
        ? null
        : today.status === 'idle'
          ? t('popup.todayLoading')
          : today.status === 'unsupported'
            ? t('popup.todayUnsupported')
            : today.status === 'projection-pending'
              ? t('popup.costPending')
              : today.status === 'projection-failed'
                ? t('popup.costRestart')
                : t('popup.todayFailed')

      /** The dialog body: the spend breakdown, then the balance and period. */
      const popup = open && h('div', {
        ref: popupRef, className: 'dsh-balance-popup', role: 'dialog',
        'aria-label': t('popup.title'),
        style: { ...(place ?? MEASURE_STYLE) },
      },
        h('div', { className: 'title' },
          h('span', { className: 'tlabel' },
            h(CoinGlyph, null),
            h('span', null, t('popup.title'))),
          h('span', { className: 'v' }, costReady ? formatCost(cost.costCNY) : '—')),
        costReady && cost.byModel !== undefined && Object.keys(cost.byModel).length > 0
          ? h(React.Fragment, null,
              h('div', { className: 'rule', 'aria-hidden': true }),
              h('div', { className: 'rows' },
                Object.entries(cost.byModel)
                  .sort((left, right) => right[1] - left[1])
                  .map(([name, amount]) => h(Row, {
                    key: `model:${name}`,
                    label: name === '?' ? t('popup.unknownModel') : name,
                    value: formatCost(amount),
                  })),
              ))
          : null,
        // The day block sits between the session's own rows and the account:
        // it answers "how much today, across everything?" without ever
        // touching the strip's per-conversation reading.
        h('div', { className: 'rule', 'aria-hidden': true }),
        todayReady
          ? h(React.Fragment, null,
              h('div', { className: 'rows' },
                h(Row, { label: t('popup.today'), value: formatCost(todayBody.todayCNY) }),
                h(Row, { label: t('popup.trend7'), value: formatCost(weekTotal) }),
              ),
              h(DayTrend, { days: todayBody.days, label: t('popup.trend7') }),
            )
          : h('div', { className: 'note' }, todayHint),
        h('div', { className: 'rule', 'aria-hidden': true }),
        h('div', { className: 'rows' },
          h(Row, {
            label: t('popup.account'),
            value: source !== undefined
              ? `${source.label}${provider ? ` · ${provider}` : ''}`
              : '—',
          }),
          balance.status === 'ok' && summary !== undefined
            ? kind === 'mimo-plan'
              ? h(React.Fragment, null,
                  h(Row, {
                    label: t('plan.code'),
                    value: summary.planCode || summary.endAt || '—',
                  }),
                  summary.endAt
                    ? h(Row, { label: t('plan.period'), value: summary.endAt })
                    : null,
                  h(Row, {
                    label: `${t('plan.total')} / ${t('plan.used')}`,
                    value: `${formatTokens(summary.totalCredits)} / ${formatTokens(summary.usedCredits)}`,
                  }),
                  h(Row, { label: t('plan.left'), value: formatTokens(summary.leftCredits) }),
                )
              : kind === 'mimo'
                ? h(React.Fragment, null,
                    h(Row, {
                      label: t('popup.balance'),
                      value: formatAmount(summary.currency || 'CNY', summary.total),
                    }),
                    h(Row, {
                      label: `${t('balance.cash')} / ${t('balance.gift')}`,
                      value: `${formatAmount(summary.currency, summary.cash)} / ${formatAmount(summary.currency, summary.gift)}`,
                    }),
                    h(Row, {
                      label: t('balance.credit'),
                      value: `${formatAmount(summary.currency, summary.creditAvailable)} / ${formatAmount(summary.currency, summary.creditLimit)}`,
                    }),
                    h(Row, {
                      label: t('balance.frozen'),
                      value: formatAmount(summary.currency, summary.frozen),
                    }),
                  )
                : h(React.Fragment, null,
                    h(Row, {
                      label: t('popup.balance'),
                      value: formatAmount(summary.currency || 'CNY', summary.total),
                    }),
                    h(Row, {
                      label: `${t('balance.topped')} / ${t('balance.granted')}`,
                      value: `${formatAmount(summary.currency, summary.topped)} / ${formatAmount(summary.currency, summary.granted)}`,
                    }),
                  )
            : null,
          peakValley
            ? h(Row, { label: t('popup.period'), value: t(period === 'peak' ? 'pricing.peak' : 'pricing.offpeak') })
            : null,
        ),
        h('div', { className: 'note' }, `${t('popup.method')} ${t('popup.free')}`),
        costReady && Array.isArray(cost.unmatched) && cost.unmatched.length > 0
          ? h('div', { className: 'warn' }, `${t('popup.unmatched')} ${cost.unmatched
              .map(name => (name === '?' ? t('popup.unknownModel') : name))
              .join(' · ')}`)
          : null,
        costHint === null ? null : h('div', { className: 'warn' }, costHint),
      )

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', {
          ref: buttonRef, type: 'button', className: 'dsh-balance-strip',
          title: tooltip, 'aria-haspopup': 'dialog', 'aria-expanded': open,
          style: tone ? { color: tone } : undefined,
          onClick: () => (open ? setOpen(false) : openDialog()),
        },
          h(CoinGlyph, null),
          h('span', null, stripText),
        ),
        createPortal && popup ? createPortal(popup, document.body) : popup,
      )
    }

    return {
      /** Required browser services; the plugin stays inactive without them. */
      inject: ['slots', 'locale'],
      apply(ctx) {
        t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, STRINGS), 'dsh-balance-panel: dictionary')
        ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register(
          { name: 'conversation.composer.dock', id: '@cirmaster/dsh-balance-panel', order: 20 },
          BalanceStrip,
        )), 'dsh-balance-panel: composer balance strip')
      },
    }
  },
})
