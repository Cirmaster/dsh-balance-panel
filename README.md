# DeepSeek 余额面板 / DeepSeek balance panel

在 DeepSeek Harness 对话工具条里一行小字实时显示 **本会话消费 / 账户余额 / 峰谷计价时段** 的插件，点击弹出的明细里另有**今日总消费与最近 7 天趋势**（跨全部会话）。
A plugin that shows **this conversation's spend, your account balance, and the current pricing period** as one muted line in the DeepSeek Harness composer toolbar, with a click-open detail dialog that also carries **today's account-wide spend and a 7-day trend**.

## 安装 / Install

```bash
# npm
npx -p @deepseek-ai/dsh dsh plugin --profile web add @cirmaster/dsh-balance-panel

# 或直接从 GitHub
npx -p @deepseek-ai/dsh dsh plugin --profile web add github:Cirmaster/dsh-balance-panel
```

更新插件后需**完全重启 DeepSeek Harness**（退出进程再打开）——消费统计投影注册在 Host 端，刷新页面不够。

At a glance: composer-toolbar strip with per-conversation spend, the balance of the account behind the selected model, and the peak/off-peak tag — free account lookups only, no tokens spent.

## 功能 / Features

- **对话内常驻一行**：打开任意会话，输入框下方自动显示「会话 ¥0.42 · 余额 ¥2.77 · 空」，与工具条风格融为一体，零点击、每 60 秒自动刷新。
  An **always-on one-liner below the composer**: `Session ¥0.42 · Balance ¥2.77 · off`, in the toolbar's own style, refreshed every 60 seconds.
- **本会话消费（按会话记账）**：逐笔统计本对话每次模型请求的 token 用量，按**请求发生当时**的峰谷单价与模型价目计费累加。切换对话即显示该对话自己的消费，互不混淆。
  **Per-conversation spend**: every billed model request in this conversation is priced at the peak/off-peak rate and model rate card in effect when it ran. Switching conversations shows that conversation's own total.
- **点击弹出明细**（与"Token 用量"弹窗同款交互）：**按模型列出本会话花费**（每个模型一行，含未知模型）、**账户口径的今日消费 + 最近 7 天迷你趋势**、余额构成（充值 / 赠送）、当前计价时段、未收录模型的估算标注。**token 用量明细不在此重复**——那归工具条上的"Token 用量"弹窗管。不再占用侧边栏。
  **Click for a dialog** (the Token-usage popup's interaction): **per-model spend rows** for this conversation (one row per model, unknown models included), **today's account-wide spend plus a 7-day mini trend**, the balance split (top-up / granted), the billing period, and estimate flags for unlisted models. **Token counts are not duplicated here** — they belong to the toolbar's Token-usage dialog. Nothing lives in the sidebar.
- **今日总消费只在弹窗里**：条上那行仍然只讲本会话（会话 · 余额 · 峰谷），**不塞跨会话数字**。弹窗里额外给出「今日消费」「最近 7 天」两行与 7 根小柱子的迷你趋势（今天高亮、柱高按本周峰值缩放，悬停看当天精确金额）。口径是**北京时间自然日**、本机所有会话（含子代理会话；fork 继承过来的历史前缀不会重复计一次）。首次打开弹窗时 Host 回填历史，之后的刷新只重算有新事件的会话。
  **Today's total lives in the dialog, never on the strip**: the line above the composer still speaks about this conversation alone (session · balance · period) and never carries a cross-conversation figure. The dialog adds a **Today** row, a **Last 7 days** row and seven thin bars (today accented, each bar hover-titled with its exact figure). The day boundary is the **Beijing calendar day**; the figure spans every conversation on this machine, subagent sessions included, and a fork-inherited prefix is billed once. The first dialog open after a restart backfills history; later refreshes only re-fold conversations with new events.
- **余额跟随当前模型**：会话用哪个渠道的模型，余额就显示哪个账户——MiMo 显示小米账户（现金/赠金/授信），Token Plan 渠道显示套餐余量，DeepSeek 模型显示 DeepSeek 余额。跟随的是**模型选择器的当前选择**（`modelSelection` 投影），切换后立即生效、**无"加载中"过渡**：插件预取所有渠道账户，切换时本地秒切。条上**不再写渠道名**（余额本来就跟着你选的模型走，再写一遍等于重复选择器）；渠道没有余额接口、或该模型未收录价目时，**整段余额直接不显示**，只留会话消费，而不是挂一个"—"。
  **Balance follows the model**: whichever channel the session's model bills against is the account shown — the Xiaomi account for MiMo, plan remaining for Token Plan channels, DeepSeek for DeepSeek models. It follows the **live selector choice** (the `modelSelection` projection) and applies instantly with **no loading state**: all accounts are prefetched, so a switch picks the cached account locally. The strip **names no channel** — the balance already follows the selected model — and when a channel has no balance API, or the model has no rate card, the **whole balance segment is dropped**: only the session spend remains, never a "—" placeholder.
- **峰谷标签按需显示**："峰 / 空"只在当前模型的价目确实随峰谷浮动时显示（DeepSeek 系）；MiMo 等平价模型不显示。
  **Peak/off-peak tag on demand**: the tag appears only when the current model's rate card actually swings with the clock (DeepSeek cards); flat-rate models such as MiMo show none.
- 中英文界面随 DSH 语言设置切换。
  English and Chinese copy follows the DSH language setting.

## 计费说明 / Billing

**查询余额不扣钱，也不会加速余额消耗。** 余额只在调用大模型产生 token 时扣减；本插件只调用免费的账户查询接口 `GET /user/balance`，不调用任何模型、不产生 token。

**显示向上取整 / amounts round up.** 条上与明细里的消费金额一律进位显示（≥ ¥0.01 进到分，< ¥0.01 进到 0.0001 元），所以显示值不会低于记账值；余额数字仍按标准四舍五入（不虚增可用余额）。记账本身精确到 0.000001 元后累加，进位只发生在显示层。Spent amounts round up for display (to a fen at ¥0.01 and above, to ¥0.0001 below), so a shown figure never understates the ledger; balances still round normally. Pricing is accumulated at 0.000001 CNY precision — only the rendering rounds up.

**Balance queries are free.** Balance is spent only on model usage (tokens). This plugin only calls the free account endpoint `GET /user/balance` — no model requests, no tokens.

## 峰谷计价 / Peak & off-peak pricing

消费统计按 DeepSeek 官方计价规则折算（[官方定价页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)）：

Per the official DeepSeek pricing rules ([pricing page](https://api-docs.deepseek.com/quick_start/pricing/)):

- **计费按模型逐笔归属**：每笔请求按它实际使用的模型计价，对话中途换模型，新旧请求各按各的价目，自动切换。
  **Per-request model attribution**: each request is priced under the model it actually used — switching models mid-conversation reprices nothing retroactively.
- **高峰时段**：北京时间周一至周五 9:00–12:00、14:00–18:00（不含中国法定节假日）。
  **Peak**: weekdays 09:00–12:00 and 14:00–18:00 Beijing time (excluding Chinese public holidays).
- **空闲时段**：其余全部时段（夜间、周末及中国法定节假日全天），价格为高峰价的 **5 折**。
  **Off-peak**: every other hour — nights, weekends and holidays in full — at **half** the peak rate.

内置价目（元 / 百万 tokens，空闲 / 高峰），界面不展示价目表，仅用于折算：

| 匹配模型 / Model | 输入（缓存命中）/ Input (hit) | 输入（未命中）/ Input (miss) | 输出 / Output |
|---|---|---|---|
| 名称含 `flash` / `chat`（deepseek-flash、旧名 deepseek-chat） | 0.02 / 0.04 | 1 / 2 | 4 / 8 |
| 名称含 `pro` / `reasoner`（deepseek-v4-pro 等） | 0.15 / 0.30 | 4.5 / 9 | 13.5 / 27 |

**其他模型**（如 MiMo 等非 DeepSeek 系）不在内置表中：默认按最接近档（pro）估算，并在弹窗里标注"未在价目表中"。要精确折算，在 **profile 的 `cordis.patch.yml`**（如 `~/.dsh/profiles/desktop/cordis.patch.yml`）里补上该模型的价目。自定义价目默认**平价**（不随 DeepSeek 峰谷翻倍）；若某渠道也有峰谷浮动，加 `peakFactor: 2`。

For **other models** (non-DeepSeek, e.g. MiMo): they are not in the built-in tables — spend is estimated at the nearest card (pro) and flagged in the dialog. For exact accounting, add the model's rates to the **profile's `cordis.patch.yml`** (e.g. `~/.dsh/profiles/desktop/cordis.patch.yml`). Custom cards are **flat** by default (no peak doubling); add `peakFactor: 2` if a provider does swing with peak hours.

```yaml
# profile 的 cordis.patch.yml（示例：MiMo 实时推理档价目）
- id: dsh-balance-panel
  name: "@cirmaster/dsh-balance-panel"
  config:
    rates:
      - match: mimo-v2.6-pro-ultraspeed   # 更具体的规则放前面（首条命中生效）
        hit: 0.25                          # 元 / 百万 tokens：输入（缓存命中）
        miss: 30                           # 输入（未命中）
        out: 60                            # 输出
      - match: mimo-v2.6-flash
        hit: 0.02
        miss: 1
        out: 2
      - match: mimo-v2.6-pro
        hit: 0.025
        miss: 3
        out: 6
```

注意：插件不跟踪中国法定节假日日历（节假日白天的"高峰"标签与折算可能偏高）；价格如有调整以[官方定价页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)为准，届时需更新插件内置价目（`index.js` 的 `RATES`）。

Note: the plugin does not track the Chinese holiday calendar; prices always follow the [official pricing page](https://api-docs.deepseek.com/quick_start/pricing/) and the built-in rate table (`RATES` in `index.js`) must be updated when they change.

## 使用 / Usage

1. 打开任意会话，**输入框下方**即自动出现那一行：本会话消费 · 账户余额 · 当前计价时段。
   Open any conversation: the line appears **below the input box** — session spend · account balance · billing period.
2. 点击该行弹出明细小窗（Esc 或点击空白处关闭）。
   Click the line for the detail dialog (Esc or an outside click closes it) — it also carries the account-wide **today** figure and the **last 7 days** trend.

## 配置 / Configuration

需要一个 DeepSeek 开放平台 API Key。凭据解析顺序：已安装的凭据存储（设置 → 模型中保存的 API Key）优先，其次读取环境变量 `DEEPSEEK_API_KEY`。Key 只留在 Host 进程内，接口只返回余额数字，绝不返回 Key 本身。

A DeepSeek open-platform API key is required. Resolution: the installed credential store first (the API key saved in Settings → Models), then the `DEEPSEEK_API_KEY` environment variable. The key stays on the Host; the route returns balance numbers only, never the key.

可选字段（写在 profile 的 `cordis.patch.yml` 该行 `config` 里）：

| 字段 / Field | 默认 / Default | 说明 / Meaning |
|---|---|---|
| `apiKeyEnv` | `DEEPSEEK_API_KEY` | 凭据引用 / 环境变量名 / Credential reference and environment variable name |
| `apiBaseURL` | `https://api.deepseek.com` | 开放平台 API 地址 / Open-platform API origin |
| `cacheSeconds` | `30` | 成功结果的缓存秒数 / Cache window for successful answers |
| `requestTimeoutMs` | `20000` | 单次查询超时（毫秒）/ Upstream query deadline (ms) |
| `rates` | `[]` | 自定义模型价目：`[{ match, hit, miss, write?, out, peakFactor? }]`，元 / 百万 tokens；默认平价（`peakFactor: 1`）/ Extra model rate cards, flat unless `peakFactor` is set |

## 限制 / Limitations

- 余额显示的是**开放平台 API Key 的余额**（充值余额 + 赠送余额），不是网页版 DeepSeek 账号余额。
  Shows the **open-platform API-key balance** (toped-up + granted), not the web-chat account balance.
- 消费统计基于会话日志中各次请求上报的 token 用量（与"Token 用量"同一数据源）；某次请求若未上报用量则无法计入。
  Spend folds the provider-reported token usage in the session log (the Token-usage data source); a request that reported no usage cannot be priced.
- 数据为定时快照（30 秒缓存 + 60 秒刷新），不是逐笔扣费流水。
  The balance is a polled snapshot (30 s cache, 60 s refresh), not a per-request billing feed.
- **今日数字按弹窗打开时折算**：只在弹窗打开期间刷新（60 秒 + 每次会话结算后），不做后台轮询，关掉弹窗就停。首次打开（以及更新后首次打开）要重建历史日账，可能停顿一两秒；之后只重算有新事件的会话。
  **The day figure is folded when the dialog opens**: it refreshes only while the dialog stays open (every 60 s, and after each settled request) and never polls in the background. The first open — and the first open after an update — rebuilds history and can pause for a moment; afterwards only conversations with new events are re-folded.
- 今日 / 最近 7 天只统计**本机这个 DSH 安装的会话日志**（日志被删除的会话不再计入），按**北京时间自然日**归日；未收录价目的模型仍按最接近档估算，与真实账单可能有偏差。账本每会话保留最近 8 天。
  Today and the 7-day trend count **this DSH installation's session logs only** (a deleted log stops counting), bucketed by **Beijing calendar day**; unlisted models are still estimated at the nearest card. Each conversation keeps the last 8 days of buckets.
- **接口报错不打扰**：请求失败时条上继续显示上一次成功的余额，直到下次查询成功才换成新数据；正文永不显示报错（仅在从未加载成功时显示"—"，原因放在悬停提示里）。
  **Failures stay quiet**: a failed request keeps the last successful balance on display until a request succeeds; the strip never shows an error message (a bare "—" before the first success, with the reason only in the hover hint).

## 故障排查 / Troubleshooting

- **更新插件后必须完全重启 DeepSeek Harness**（退出进程再打开）：消费统计的投影注册在 Host 端，仅刷新页面不会生效。弹窗底部的提示行会显示具体状态（重启提醒 / 注册失败原因）。
  After updating the plugin, **fully restart DeepSeek Harness** (quit the process, then reopen): the spend projection registers on the Host, so a page refresh alone is not enough. The dialog's warning line reports the exact status.
- 升级到带日账本的版本后，弹窗里先显示「正在汇总今日消费…」是正常的一次性回填：`balanceCost` 投影的状态版本升到 5，旧 checkpoint 作废并按日志重建。
  After upgrading to a build with the day ledger, the dialog may show "Folding today's spend…" once: the `balanceCost` projection's state version moves to 5, so old checkpoints are discarded and history is refolded from the log.
- 余额接口持续失败且从未成功加载时条上显示"—"，鼠标悬停可看具体原因（超时 / 网络 / 限流 / 上游故障）；一旦成功过，之后的失败就静默保留旧数据。
  When the balance route never succeeded the strip shows a bare "—"; hover it for the cause (timeout / network / rate-limited / upstream). After the first success, later failures silently keep the old figures.

## 隐私 / Privacy

余额查询请求由 Host 进程直接发往 `api.deepseek.com`，只携带 API Key 查询余额；不上传任何其他数据，不接入遥测。消费统计（含今日 / 近 7 天汇总）在本地由会话日志折算，只读取本机的会话日志与投影缓存，不发送到任何服务。

The Host queries `api.deepseek.com` with the API key for the balance only; nothing else is uploaded and no telemetry is involved. Spend — including the today / 7-day fold — is computed locally from this machine's session logs and projection cache, never sent anywhere.
