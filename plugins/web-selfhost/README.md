# 自建搜索与抓取

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）的 `web_search` 和 `web_fetch` 提供两个提供方，后端是你自己部署的服务：

| 提供方 id | 请求 | 后端 |
|---|---|---|
| `selfhost-searxng` | `GET {baseURL}/search?q=...&format=json` | SearXNG |
| `selfhost-crawl4ai` | `POST {baseURL}/crawl`，请求体 `{"urls": [url]}` | Crawl4AI，也可以是前面套了一层路由的兼容服务 |

dsh 默认用本地 HTTP 抓取网页；搜索在 DeepSeek 模型上走 Messages 搜索，消耗模型 token，在其他模型上走 DeepSeek Search API，按次计费。换成自建服务后，搜索不再产生这些费用。

## 要求

- dsh `>=0.2.2-rc.1 <0.5.0`
- 一个同时提供上面两个接口的服务，通过 `X-API-Key` 请求头鉴权。如果 SearXNG 和 Crawl4AI 分开部署，可以在前面加一层 nginx 统一转发。

## 安装与启用

只安装插件不会改变任何行为：没配置 `baseURL` 时，两个提供方都处于不可用状态。启用需要三步。

1. 安装 `@shellraining/dsh-web-selfhost`。
2. 在 profile 的 `cordis.patch.yml` 中填写服务地址，并把 dsh 的搜索和抓取固定为这两个提供方：

   ```yaml
   - id: web-selfhost
     name: '@shellraining/dsh-web-selfhost'
     config:
       baseURL: https://crawl.example.com

   - id: web
     name: '@deepseek-ai/dsh-web'
     config:
       searchProvider: selfhost-searxng
       fetchProvider: selfhost-crawl4ai
   ```

   第二段 `web` 也可以不写，改在 GUI 的「插件 → 内置 → 网页搜索与获取」（0.3 里这一组叫「内置插件配置」）里选择提供方。注意本插件为纯宿主后端插件，不带前端配置页，`baseURL` 等插件自身参数仍需在 profile 的 `cordis.patch.yml` 中配置。
3. 提供 API Key，三种方式按优先级排列：config 里的 `apiKey`；dsh 凭据库中名为 `CRAWL_API_KEY` 的引用；启动 dsh 的环境里的同名环境变量。`apiKey` 是明文，只适合写进不公开的私有配置，公开仓库里不要写。配置了 `baseURL` 但没有可用的 Key 时，宿主会隐藏对应的 `web_search` / `web_fetch` 工具；如果固定用了这两个提供方却没有配置 `baseURL`，工具仍会显示，但每次调用都会报提供方不可用。

## 配置

| 字段 | 默认值 | 说明 |
|---|---|---|
| `baseURL` | 空，未启用 | 服务根地址 |
| `apiKey` | 空 | 明文 API Key，优先于凭据引用 |
| `apiKeyEnv` | `CRAWL_API_KEY` | 凭据引用名 |
| `searchResults` | `10` | 单次搜索最多返回的结果数 |
| `timeoutMs` | `90000` | 单次请求的超时时间（毫秒）；实际耗时还受宿主 `tool-web` 工具级预算限制，见下节 |
| `maxBodyChars` | `100000` | 抓取正文超过这个长度会被截断 |
| `minContentChars` | `200` | 正文短于这个长度视为可疑 |
| `qualityHints` | `true` | 是否在结果里附加质量提示 |

### 宿主 `tool-web` 超时预算

宿主 `@deepseek-ai/dsh-tool-web` 默认对工具调用施加硬超时：抓取 `fetchTimeoutMs: 30000`（30 秒）、搜索 `searchTimeoutMs: 60000`（60 秒）。即使本插件默认 `timeoutMs` 为 `90000`，超过宿主预算的请求仍会被宿主提前中止。

若 Crawl4AI 渲染重型页面需要超过 30 秒（例如希望完整使用 `90000` 毫秒预算），请在 profile 的 `cordis.patch.yml` 中同步调大 `tool-web` 的 `fetchTimeoutMs` / `searchTimeoutMs`：

- **CLI / SDK**（`tool-web` 为顶层插件行）：

  ```yaml
  - id: tool-web
    name: '@deepseek-ai/dsh-tool-web'
    config:
      fetch: true
      fetchTimeoutMs: 90000
      searchTimeoutMs: 90000
  ```

- **Web / Desktop**（`tool-web` 挂在各会话 preset，如 `preset-standard`、`preset-chat`、`preset-ptc`、`preset-cordis` 的 `config.plugins` 内）：Cordis patch 覆盖行的 `config` 是整段替换而非深层合并，覆盖对应 `preset-*` 行时需保留该 preset 原有的 `plugins` 列表，并将其中的 `tool-web` 项改为：

  ```yaml
  - id: tool-web
    name: '@deepseek-ai/dsh-tool-web'
    config:
      fetch: true
      fetchTimeoutMs: 90000
      searchTimeoutMs: 90000
  ```

  升级 dsh 后，要以新版本自带的 `plugins` 列表为准重新改一遍。dsh 0.4 移除了 `@deepseek-ai/dsh-workflow-ptc` 和 `@deepseek-ai/dsh-tool-workflow`，而 0.3 的 `preset-standard` 和 `preset-cordis` 启用了它们，沿用旧列表会让这两个 preset 无法启动。0.4 还给 standard、ptc、cordis 新增了 `@deepseek-ai/dsh-progress-updates`，沿用旧列表会缺少它。

## 质量提示

结果可能有问题时，插件会在返回给模型的内容末尾附一句提示，请 agent 在回复里告诉用户是哪个 URL 或查询、出了什么问题，方便之后人工汇总，再去修复自建服务。插件本身不写文件，也不上报任何数据。

会触发提示的情况：

- 请求失败或超时，提示附在错误信息后面。用户主动取消的请求不提示。
- 抓到的正文过短，或者正文较短且开头像 Cloudflare 验证页、要求开启 JavaScript 的页面、验证码、拒绝访问页或登录墙。（搜索无结果时不向 `content` 写入提示，以免占据前端搜索卡片的摘要位。）

## 开发

```sh
pnpm --filter @shellraining/dsh-web-selfhost build
```
