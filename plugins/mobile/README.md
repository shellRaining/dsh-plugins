# dsh-mobile

DSH 网页版的手机端适配：左侧会话栏改成推开式抽屉，可以左右滑动开合，侧栏跟着手指移动。

## 使用

只在触摸屏（`pointer: coarse`）上、并且宿主处于抽屉模式（视口宽度小于 768px）时生效。桌面浏览器和带触摸屏的笔记本不受影响。

**推开式抽屉**：打开侧栏时，对话列、右栏、底栏和左上角的按钮一起右移一个侧栏宽度，露出的那一条对话只变暗、不模糊，点一下关闭。点 ☰ 或侧栏里的收起按钮开关时也是这个效果，时长和曲线与宿主侧栏一致。

**手势**：

| 手势 | 从哪里开始 | 结果 |
| --- | --- | --- |
| 向右横滑 | 对话列任意位置，包括顶栏和输入区周围 | 打开侧栏 |
| 向左横滑 | 侧栏里，或右边露出的那条对话 | 关闭侧栏 |

拖动时侧栏和对话列跟着手指走。松手时拖过一半，或者甩动速度超过约 0.35px/ms，就完成开合，否则弹回原位。松手时手指还在朝终点移动，就沿用手指的速度减速走完；手指已经停住，就从静止起步，用宿主的曲线走完。

以下情况交给页面自己处理，不触发开合：

- 手指移动 6px 时横向位移不到竖向的 1.5 倍，当作滚动。判断要赶在浏览器开始滚动（约 8px）之前，所以距离取得比较小。
- 从输入框或其他可编辑区域开始。
- 从还能朝手指方向横向滚动的内容开始，比如已经往左滚过的宽表格；或者从自己处理横向拖动的元素开始（`touch-action` 不允许横向平移）。
- 两根手指，或者按住超过 0.5 秒才开始移动（通常是在选文字）。
- 页面上有选中的文字，或者页面被双指放大了。
- 右栏全屏时。

横滑结束后，如果浏览器补发了一次点击，插件会把它忽略，免得松手时误点到链接、按钮或遮罩。这个拦截最多保持 0.4 秒，下一次触摸开始时就解除，不影响紧接着的正常点按。

Safari 标签页里从屏幕左边缘右滑是浏览器的“返回”，网页拦不住，从离边缘稍远的地方开始滑即可。添加到主屏幕后没有这个手势。

**整页不再被拖动**：在没有可滚动内容的地方上下拖（比如会话不多时的侧栏、遮罩、顶栏、短对话），iOS 默认会把整个页面拖下来回弹，露出页面下面的空白。插件会取消这类滑动，页面保持不动；能滚动的列表和对话照常滚动，滚到头时只在列表内部回弹。输入框里的拖动不处理。Safari 标签页里在这些地方下拉不会再触发刷新。

## 安装

```sh
dsh plugin --profile web add @shellraining/dsh-mobile
```

安装后刷新页面。首次安装需要重启 DSH 才会加入 profile。

## 本地开发

```sh
pnpm install
pnpm --filter @shellraining/dsh-mobile build
```

npm 上还没有这个包时，按仓库[质量与验证](../../docs/quality.md)中“本地链接与即时预览”一节，先在 profile 的 `pnpm-workspace.yaml` 写好 `overrides` 链接到本目录，再把包名和版本号加进 profile `package.json` 的 `dependencies` 与 `dsh.profile.bundles`，执行 `dsh plugin --profile <名称> install` 后重启 DSH。之后只改客户端代码时，重新构建并刷新页面即可。

在电脑上调试可以用 Chrome 开发者工具的设备模拟（会把 `pointer` 模拟成 `coarse` 并产生触摸事件），宽度设在 768px 以下。

## 实现与限制

插件只有客户端部分，开合通过注入的 `ctx.layout.toggleSidebar()` 完成，不改宿主状态逻辑。推开效果是一段只在 `@media (pointer: coarse)` 下生效的样式；手势用触摸事件实现，只在触屏窄视口挂监听，其中 `touchmove` 不是 passive，判定为横滑后取消页面滚动。

跟手时插件在侧栏、遮罩和被推开的元素上写内联的 `transform`、`opacity`、`visibility`、`transition` 和 `will-change`；松手后用内联过渡从手指停下的位置播到终点，时长不超过宿主的 `--ds-transition-duration-slow`，再撤掉内联样式交回宿主。系统开启“减少动态效果”时不播动画。插件按松手那一刻宿主的开合状态决定是否调用 `toggleSidebar()`，手势期间侧栏被别处开合也不会反向切换。

非 passive 的 `touchmove` 在手势没开始时只做一次判断就返回，但每次滚动的第一个 `touchmove` 都要等主线程处理完，流式输出很忙时滚动起步可能稍慢。在外层设置 `touch-action` 管不到对话滚动容器内部，所以没有采用。

整页回弹没法只靠样式关掉：Safari 的 `overscroll-behavior` 对没有可滚动内容的容器不起作用（[MDN 兼容数据](https://github.com/mdn/browser-compat-data/blob/main/css/properties/overscroll-behavior.json)的说明），宿主的根元素正是这种情况。所以竖向滑动开始时，插件沿起手元素往上找能竖向滚动的容器，找不到就取消这次滑动。会话列表另加了 `overscroll-behavior-y: contain`，滚到头时不连带整页。

宿主没有公开抽屉的 DOM 接口，依赖的结构集中在 [src/host.ts](src/host.ts)：

| 依赖 | 用途与风险 |
| --- | --- |
| 框架上的 `data-sidebar-drawer`、`data-sidebar-collapsed`、`data-rightbar-fullscreen` | 判断抽屉模式、开合状态和右栏全屏。 |
| `[data-sidebar-mask]` 及其后两个兄弟元素（左栏、中栏），中栏后紧跟 `[data-rightbar-col]` | 定位侧栏和要推开的中栏。顺序对不上时插件不起作用，宿主自己的开关照常工作。 |
| `[data-shell-bottom]`、`[data-shell-leading]` | 和中栏一起推开的底栏与左上角按钮区。 |
| 左栏内联的 `width` | 抽屉宽度（默认 280px，最多视口宽度减 48px），写到框架的 `--dsh-mobile-drawer-width` 上供推开样式使用；读不到时按 `min(280px, 100vw - 48px)`。 |
| 宿主收起时左栏 `translateX(-100%)` 加延迟的 `visibility: hidden`，打开时 `transform: none` | 收尾的终点与这些值一致，撤掉内联样式时不跳。 |

其他限制：

- 推开期间中栏带 `transform`，其中 `position: fixed` 的元素会跟着中栏走。此时中栏被宿主设为 `inert` 并盖着遮罩，不影响操作；收起后不留 `transform`。
- 遮罩的模糊被去掉了；侧栏自身的背景（包括 Fluent 主题的亚克力模糊）不变，拖动时的帧率取决于主题。
- 只适配左侧会话栏。右栏（文件、浏览器、终端）仍用顶栏按钮开关。

依据 DSH `0.3.0-rc.2` 的 `@deepseek-ai/dsh-client-ui-layout` 与 `@deepseek-ai/dsh-client-ui-sidebar` 源码实现。升级 DSH 后先核对上表的属性和结构，再在手机上实际滑一遍：打开、关闭、拖一半松手弹回、快速甩动、上下滚动对话、横向滚动宽表格、选文字。类型检查和构建不能替代这些页面验收。

## 许可

MIT
