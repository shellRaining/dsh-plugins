# 会话自动命名

[简明说明](README.md) | 配置详解

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）的会话标题 provider。它让模型只生成标题中有意义的部分，再按你选的版式拼起来，例如：

```text
feat: add dark mode to settings
feat：给设置页增加深色模式
feat/261022/add dark mode to settings
给设置页增加深色模式
```

标题最多由三段组成：

| 段 | 由谁生成 | 说明 |
|---|---|---|
| `type` | 模型 | 从允许列表中选一个（`feat`、`fix` 等）。 |
| `date` | 本插件 | 本地格式化，模型看不到。 |
| `summary` | 模型 | 普通文本，不做 slug 化，语言可指定。 |

只会向模型要求你用到的那几段。

## 要求

- dsh `>=0.4.0-alpha.1 <0.5.0`，更早的 dsh 请用 0.1.7
- Node.js 24.9 及以上

dsh 同一时间只允许一个异步标题 provider。本包的 bundle 会禁用自带的 `session-title-llm`，不要同时启用别的 provider（比如 all-prompts 那个 bundle）。

## 安装

在 Plugins 页面安装 `@shellraining/dsh-session-auto-rename`，或运行：

```sh
dsh plugin --profile web add @shellraining/dsh-session-auto-rename
```

从旧包迁移时，先备份配置并移除 `@shellraining/dsh-session-title-layout`，不要同时启用两者。原来的配置 ID `session-title-layout` 保持不变，迁移说明见 [简明说明](README.md)。

安装 bundle 会插入一行默认配置（`conventional` 版式）。要自定义，在 profile 的 `cordis.patch.yml` 里覆盖这一行：

```yaml
- id: session-title-layout
  config:
    preset: type-summary
    separator: "："
    summaryLanguage: 中文
    automatic: all-prompts
```

如果你是按路径加载插件而不是安装 bundle，就自己插入这一行，`name` 指向 `lib/index.js`。两种方式不要同时用，否则行 id 会冲突。

已安装包的代码更新后需要重启 dsh；配置变更按 profile 的 patch 重载模式生效。

## 配置

所有字段都可省略。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `preset` | `conventional` | `conventional` 为 `type/date/summary`，以 `/` 连接；`type-summary` 为 `type/summary`，以 `/` 连接；`summary` 只有摘要。 |
| `segments` | 取自预设 | 有序列表，元素为 `type`、`date`、`summary`。必须含 `summary`，不可重复。 |
| `separator` | 取自预设 | 段与段之间的文本，如 `": "` 或 `"："`。 |
| `types` | `feat, fix, refactor, docs, chore, style, test, perf, build, ci, revert` | `type` 的允许值，比较时不区分大小写。 |
| `dateFormat` | `YYMMDD` | 支持 `YYYY`、`YY`、`MM`、`DD`，使用本地时间。 |
| `dateSource` | `session-created` | `session-created` 使重新生成标题时日期保持不变；`now` 用生成时刻。 |
| `summaryStyle` | `detailed` | `detailed` 写一句描述性短语；`concise` 只写一个动词加宾语，如 `移除 Authorization 请求头`。 |
| `summaryMaxLength` | `40`（`concise` 为 `24`），并受 80 UTF-8 字节预算约束 | 摘要最多字符数。未显式设置时，同时按非摘要段的 UTF-8 字节开销动态限制摘要预算（如默认 `conventional` 下中文最多 21 字），确保完整落入宿主 80 字节上限；显式设置时按用户配置为准。 |
| `summaryLanguage` | 跟随用户语言 | 摘要语言，如 `中文`、`English`。 |
| `automatic` | `first-prompt` | `first-prompt` 只生成一次；`all-prompts` 随新消息重新生成。 |
| `provider`、`model` | 见“选择模型” | 固定生成标题用的模型，要么都设要么都不设。 |
| `maxInputChars` | `8000` | 发给模型的用户文本预算：第一条消息加能放下的最新几条，每条最多取 2000 字符。 |
| `maxOutputTokens` | `4096` | 标题请求的输出 token 上限（推理模型会自动选用支持的最低思考档位）。 |
| `timeoutMs` | `60000` | 标题请求的超时。 |

配置无效时插件在激活阶段报错，并指出字段名。

## 选择模型

标题默认用会话当前的模型和它支持的最低思考档位。要换模型，打开本插件的详情页，在「会话标题」里选择：跟随主模型、跟随「设置 → 模型」里的辅助模型，或者指定一个模型和思考档位。这项设置保存在 `auxiliary-model-session-title` 这一行，和 dsh 自带的标题插件共用，之前给自带插件选过的模型会继续生效。

`session-title-layout` 下写了 `provider` 和 `model` 时以它们为准，详情页不再显示上面的设置。删掉这两项就能改用界面选择。

## 行为

- 模型回复不可用（没有 JSON、没有 summary，或 `type` 不在允许列表）时本次调用失败，会话保留当前标题，不会猜一个。
- 标题以第一条消息开启的任务为主旨，后续追问不会把标题带偏。重新生成时，本插件上次写的标题会一并发给模型，主旨没变就沿用原来的说法。
- 版式变更只影响之后生成的标题。已有标题以纯文本存于会话日志，不会被改写。
- 标题仍会经过 dsh 自身的规范化和字节上限。

## 隐私

标题生成会把你的提示词发给所配置的模型路由。使用 `all-prompts` 时，每条新消息都会触发一次。请选一个你放心把提示词发过去的模型。如果这条路由是 DeepSeek 官方接口，并且开启了 Session Log 上传（dsh 默认开启），请求还会附带待上传的会话事件和环境信息。

## 开发

```sh
pnpm install # 在 monorepo 根目录运行；开发环境 Node 24.9+
pnpm --filter @shellraining/dsh-session-auto-rename typecheck
pnpm --filter @shellraining/dsh-session-auto-rename build # Vite 生成 JS，原生 tsc 生成声明；lib/ 不提交
```

纯逻辑（配置、prompt、解析、渲染）在 `src/format.ts`，`src/index.ts` 只负责接到 dsh 上。

## 许可证

[MIT](LICENSE)
