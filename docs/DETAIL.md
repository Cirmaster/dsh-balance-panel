# DeepSeek 余额面板 / DeepSeek balance panel

在 DeepSeek Harness 对话输入框下方常驻一行小字：**本会话消费 · 账户余额 · 计价时段**。点击弹出明细，明细里另有**今日总消费与最近 7 天趋势**。

An always-on line below the composer in DeepSeek Harness: **this conversation's spend · account balance · billing period**. Click it for the breakdown, which also carries **today's account-wide spend and a 7-day trend**.

## 它解决什么

- **按会话记账**：逐笔统计本对话每次模型请求的 token 用量，按请求发生时生效的峰谷单价与模型价目折算累加。切换对话，显示的就是那个对话自己的消费，互不混淆。
- **余额跟着模型走**：会话用哪个渠道的模型，条上就显示那个渠道的账户余额。DeepSeek 模型显示开放平台余额（充值 + 赠送拆分在弹窗里）；MiMo 显示小米账户；Token Plan 渠道显示套餐余量。跟随模型选择器的当前选择，切换即时生效，无加载态。
- **峰谷标签按需出现**：只有当前模型的价目确实随峰谷浮动时才显示"峰 / 空"（DeepSeek 系）；平价模型不显示。
- **今日总消费只看弹窗**：条上那行不塞跨会话数字；弹窗里额外给「今日消费」「最近 7 天」和 7 根柱子的迷你趋势。口径为北京时间自然日、本机全部会话（含子代理会话，fork 继承前缀不重复计），只在弹窗打开时折算。

## 显示位置

对话输入框工具条的下沿（`conversation.composer.dock`，order 20），与工具条同一视觉风格。不占用侧边栏。

## 安装

```bash
# npm
npx -p @deepseek-ai/dsh dsh plugin --profile web add @cirmaster/dsh-balance-panel

# 或直接从 GitHub
npx -p @deepseek-ai/dsh dsh plugin --profile web add github:Cirmaster/dsh-balance-panel
```

更新后需**完全重启 DeepSeek Harness**（退出进程再打开）：消费统计的投影注册在 Host 端，仅刷新页面不生效。

## 前提

需要一个 DeepSeek 开放平台 API Key。解析顺序：已安装的凭据存储（设置 → 模型中保存的 API Key）优先，其次 `DEEPSEEK_API_KEY` 环境变量。Key 只留在 Host 进程内，路由只返回余额数字。

## 配置

写在 profile 的 `cordis.patch.yml` 中该行的 `config` 里：

| 字段 | 默认 | 说明 |
|---|---|---|
| `apiKeyEnv` | `DEEPSEEK_API_KEY` | 凭据引用 / 环境变量名 |
| `apiBaseURL` | `https://api.deepseek.com` | 开放平台 API 地址 |
| `cacheSeconds` | `30` | 成功结果缓存秒数 |
| `requestTimeoutMs` | `20000` | 单次查询超时 |
| `rates` | `[]` | 自定义模型价目 `[{ match, hit, miss, write?, out, peakFactor? }]`，元 / 百万 tokens，默认平价 |

## 限制

- 显示的是**开放平台 API Key 的余额**，不是网页版 DeepSeek 账号余额。
- 消费按会话日志中上报的 token 用量折算；未上报用量的请求无法计价。
- 余额是定时快照（30 秒缓存 + 60 秒刷新），不是逐笔扣费流水。
- 接口失败不打扰：继续显示上次成功的余额，正文不显示报错；从未成功过时显示"—"，原因在悬停提示里。
- 消费金额**向上取整显示**（≥ ¥0.01 进到分，< ¥0.01 进到 0.0001 元），显示值不低于实际记账值；记账本身精确到 0.000001 元，进位只在显示层发生。余额数字仍按标准四舍五入。
- 今日 / 最近 7 天按北京时间自然日归日，只统计本机会话日志；每会话保留最近 8 天。升级后首次打开弹窗会重建历史日账（一次性）。
- 不跟踪中国法定节假日日历，节假日白天可能按高峰折算。价目以官方定价页为准，调整后需更新 `index.js` 的 `RATES`。

## 隐私

余额查询由 Host 进程直接发往 `api.deepseek.com`，只携带 API Key 查询余额；不上传其他数据，不接入遥测。消费统计在本地由会话日志折算，不离开本机。

## 许可

MIT
