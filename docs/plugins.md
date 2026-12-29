# 插件开发规范

## 新建插件

源码放在 `plugins/<目录名>`，npm 包名用 `@shellraining/dsh-<名称>`。只有客户端的插件可以照着 `plugins/vim-menu-keys` 搭，带宿主服务的参考 `plugins/session-finder`。每个包需要这些文件：

| 文件 | 要求 |
| --- | --- |
| `package.json` | 字段要求见下文 |
| `cordis.patch.yml` | 插入一条插件记录，`name` 与包名一致，`id` 不与其他插件重复。用户会按 `id` 写配置覆盖，发布后不要再改 |
| `build.ts`、`tsconfig.json` | 构建入口调用 `tools/build-plugin.ts`，类型检查选项见“TypeScript 与构建” |
| `src/index.ts` | 宿主入口，没有宿主逻辑时也要保留空的 `apply` |
| `locale/zh.json`、`locale/en.json`、`icon.svg` | 插件列表里的名称、说明和图标，见“展示信息” |
| `README.md`、`LICENSE` | 用途、用法、依赖的宿主接口和已知限制；许可证末尾写明图标来源 |

`package.json` 里容易漏的字段：

- `exports` 除入口外，还要有 `./cordis.patch.yml`、`./locale/*.json`、`./icon` 和 `./package.json`；`files` 要包含 `lib`、`cordis.patch.yml`、`locale` 和 `icon.svg`。
- `engines.dsh` 只写核对过的版本范围，`dsh.client.inject` 只列实际用到的宿主包。
- `publishConfig.access` 设为 `public`，`repository.directory` 指向插件目录。

完成后在根 README 的插件索引里加一行，再按 [质量与验证](quality.md) 检查和预览。首个版本要手动发布并绑定 trusted publishing，步骤见其中的“发布”一节。

## 展示信息

插件管理页显示的名称、说明和图标都从包内资源读取，插件没启用时也一样。缺少 `locale` 时列表直接显示 npm 包名，缺少图标时显示默认图标，类型检查和构建都不会报错，需要自己核对。

- 名称写在 `meta.title`。中文用简短的名词短语，比如“布局预设”，不带 `dsh-` 前缀，中英文之间加空格。英文只大写句首和专有名词，比如 `Side chat`、`Win10 Fluent theme`。
- 说明写在 `meta.description`，讲清楚怎么触发、有什么效果和限制，按键与界面文字照实际名称写，中英文意思一致。
- 图标在 `package.json` 里写成 `"icon": "./icon.svg"`，`exports` 的 `./icon` 指向同一个文件。

所有插件的图标用同一套风格，已迁出本仓库的插件也一样：图形取自 [Phosphor Icons](https://phosphoricons.com) 的 duotone 系列，36×36，透明底，每个图标只用一种颜色。颜色按用途选：

| 用途 | 颜色 |
| --- | --- |
| 对话与会话整理 | `#3D97F7` |
| 查找、搜索与历史 | `#12AE9B` |
| 外观、布局与图表 | `#9B7DF7` |
| 输入、工具与效率 | `#EE8427` |

从 npm 包 `@phosphor-icons/core` 的 `assets/duotone` 里取路径，填进下面的模板，不要把这个包加进依赖。浅色填充的不透明度由原来的 `0.2` 改为 `0.38`，否则在深色背景下看不清。

```svg
<svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- <图形名> (duotone) from Phosphor Icons, MIT License, Copyright (c) 2023 Phosphor Icons -->
  <g transform="translate(1 1) scale(0.1328125)" fill="<用途颜色>">
    <path d="<浅色填充>" opacity="0.38" />
    <path d="<线条>" />
  </g>
</svg>
```

选图形时避开已有插件用过的，并在 22px 下对照明暗两种背景，确认能和相邻图标区分开。`LICENSE` 末尾照现有插件写上 Phosphor Icons 的版权声明。shellRaining 品牌插件例外，用圆形头像 PNG。

## TypeScript 与构建

所有插件业务源码使用 TypeScript，放在包内 `src/`。组件用 `.tsx`，类型声明用 `.d.ts`。每包必须提供 `typecheck` 和 `build` 脚本，能从根目录通过 pnpm 递归执行。

- 启用 `strict`，新建配置同时开启 `noUncheckedIndexedAccess` 和 `exactOptionalPropertyTypes`。
- Vite 只做转译和打包，不能代替类型检查。每包 `build` 必须先运行 TypeScript 7 原生 `tsc` 的 `typecheck`，再执行 `build.ts`；声明文件由 `tsc --emitDeclarationOnly` 生成。共享适配在 `tools/build-plugin.ts`，构建脚本也纳入 strict 检查。
- 外部数据和错误先按 `unknown` 处理，再缩窄类型。宿主没有可用声明时，在适配边界定义最小接口，不用宽泛的 `any` 冒充兼容。
- 不通过 `allowJs`、`checkJs: false`、`@ts-nocheck` 或关闭 strict 留下 JavaScript 实现。新增功能不能写回编译后的 `.js`。

JavaScript 只用于生成产物和既有维护脚本。空宿主入口也放在 `src/index.ts` 并纳入构建；构建入口使用 `build.ts`，由 Node 原生执行，不引入另一套运行时。测试变更受 [质量规则](quality.md) 限制。

以当前 package exports 为准生成产物，不无故变更对外路径。根目录被跟踪的客户端产物随源码重新构建并提交；`lib/` 已被根 ignore 规则排除，不强行加入版本控制。不要手改生成文件。

## DSH 加载契约

浏览器脚本必须通过 `window.__ModuleLoader__.load` 注册，id 与包名一致。`main`、`exports`、`dsh.client`、`inject` 和 bundle patch 应相互匹配，改入口时一起核对。

优先使用正式宿主 API 和类型。没有公开类型时，把最小契约集中在包内适配模块，不把宿主内部细节散到业务层。插件需要的服务由依赖注入提供，不通过扫描全局对象碰运气。

宿主已提供的 `react`、`react/jsx-runtime`、`react-dom/client` 等模块必须保持 external，并声明实际需要的 DSH 服务。不要打包第二份 React，也不要因本地构建能通过就假定宿主一定导出了某模块。

## UI 与生命周期

优先使用 DSH 原生组件、设计 token 和语义化 DOM 锚点。不硬编码带构建 hash 的宿主类名；不得不依赖非公开结构时，将选择器与失效处理留在适配边界。

副作用放进 `ctx.effect` 等宿主生命周期，清理函数要撤销事件监听、MutationObserver、定时器、样式和自建节点。修改宿主节点时保留可恢复状态，不删除 React 管理的节点来替代正式扩展点。

异步渲染、请求和流式更新要检查当前状态是否仍有效，避免旧结果覆盖新内容。离开会话、卸载插件或元素被移除后，不再写入过期界面。

用户内容默认不可信。优先使用 textContent；确需插入 HTML / SVG 时保留现有校验和清理边界。迁移类型不能顺带移除安全限制或扩大文件、网络权限。

## 宿主样式与性能

插件 CSS 里的 `:has()` 最好放在选择器最右边的复合选择器上，也就是被选中的元素本身，并在它前面写上具体的元素、类或属性，比如 `.card:has(> img)`。`:has()` 后面还接子代或后代组合符时，最右边的复合选择器必须带类或属性，比如 `div:has(> [data-a]) > [data-b]`。如果最右边只有 `div`、`span` 这类常见标签，或者只有 `*`、`:not(...)`、`:has(...)`，比如 `div:has(> [data-a]) > div:first-child`、`div:has(> [data-a]) :has(> .x)`、`:has(> .x) > :not(.x)`，Chrome 在页面任何位置插入节点后都要做大范围的样式重算。兄弟组合符（`+`、`~`）前面的元素和最右边的元素，至少一个要带类、id 或属性。`span:has(> [data-a]) + span` 这种两边都只有标签名的写法，会让 Chrome 在兄弟元素前插入节点时，重算父元素里所有匹配最右边标签的元素，长对话里就是全部高亮代码；`:has()` 里的属性不算数。DSH 源码用 `scripts/verify-css-selectors.ts` 检查自己的样式，判定条件写在文件开头，可以对照。要定位一个没有语义属性的容器，优先用宿主的稳定属性（比如 `data-slot`），或者像 [dsh-fluent-theme](https://github.com/omdsh-dev/dsh-fluent-theme) 的 `src/host/modules.ts` 那样在运行时从宿主注入的样式表读出 CSS module 的类名，不在源码里写带构建 hash 的类名。

在一段长对话里，这样一条规则就能让一次“插入节点再读尺寸”从不到 1 ms 变成 2.5 到 15 ms，具体取决于规则形状和页面元素数量。偶尔一次影响不大，循环里反复插入再测量的代码会把页面卡住，Mermaid 测量文字尺寸就是这种情况，一张时序图大约要测 85 次。

DSH 0.2.2-rc.1 的 `@deepseek-ai/dsh-client-ui-sidebar-files` 带有两条这样的规则，上游源码在 `packages/client/ui-sidebar-files/src/client/FilesBody.module.css`：`:has(> .navigator.fill) > :not(.navigator)`，以及它在 `@media (width < 768px)` 里的变体，合计约 20 ms。0.2.2-rc.2 到 rc.5 在规则前加了 `[data-files-navigator-row]`，最右边仍是 `> :not(.navigator)`，问题还在；0.2.3-alpha.1 起改为只在行本身用 `:has()` 设置自定义属性，不再触发大范围重算。

确实需要绕开时，参照 [独立 Mermaid 插件的宿主样式适配](https://github.com/omdsh-dev/dsh-mermaid/blob/ebea6324e43c06f8377d66e60edf673939531dc6/src/host-css.ts)（宿主修复后已从插件删除，链接指向删除前的版本）：

- 用宿主注入样式时写在 `<style>` 上的属性找到样式表，再按选择器形状匹配规则，不写带构建 hash 的类名。DSH 0.2.3 起是 `data-plugin="<包名>"` 加 `data-path="src/…/<文件名>.module.css"`，0.2.2 是 `data-plugin-css="<包名>/<文件名>.module.css"`；两种都要识别。0.2.3 的类名也改成了 `<hash>_<原名>` 前缀形式，按类名形状匹配时不要假设 hash 在后。
- 只在一次同步渲染期间替换选择器，任务结束前恢复，另用 `requestAnimationFrame` 兜底，保证页面不会在缺少宿主规则时绘制。
- 匹配条件要跟着上游规则的写法走。Mermaid 的适配只认以 `:has(` 开头的选择器，上游在 rc.2 加了属性前缀后就匹配不到了；每次升级 DSH 都要确认适配仍能命中，或者已经不再需要。
- 找不到目标就什么都不做。上游修复后删除这段处理。

排查这类卡顿时，用 `PerformanceObserver` 观察 `long-animation-frame`，看 `scripts[].forcedStyleAndLayoutDuration` 是否占了大部分时长。再测量“插入节点后读 `offsetHeight` 或 `getBBox()`”的耗时，逐个停用样式表找出触发重算的规则。几条规则各自都能触发重算时，单独停用一个样式表看不出差别，这时先停用所有插件样式表，再把规则逐条放进一个临时 `<style>` 里测。

## 文档与依赖

新增依赖前确认是否可由宿主提供。所有直接依赖版本在根 `pnpm-workspace.yaml` 的 catalog 中维护，各包引用 `catalog:`；peer 兼容范围使用命名 catalog，不与开发时的精确版本混淆。依赖变动同步根 lockfile，不创建子包锁文件。构建工具在根声明，各包保留自身类型和运行时依赖。

修改安装命令、配置项、导出路径、构建方式或用户行为时同步对应插件 README。跨插件规则写在本目录，单包实现细节留在该包，不重复维护两份事实源。
