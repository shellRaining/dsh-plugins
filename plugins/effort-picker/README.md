# dsh-effort-picker

用键盘切换思考强度。

## 使用

- 在输入框键入 `/effort`（或搜「思考强度」），弹出当前模型公布的强度列表，当前值打勾。`↑`/`↓` 移动，Enter 或 Tab 选定，Escape 关闭。
- 在本页面把会话切到另一个模型后，接着进入强度选择：用 `/model` 切换时弹出上面的列表；用输入框的模型菜单切换时，菜单重新打开并直接进入它自带的“思考强度”二级页。新模型只有一档或没有强度时不弹。其他窗口或宿主改动造成的模型变化不会弹出。
- 只改强度、模型不变时不弹。按 Escape 关掉列表，强度保持切换模型时选择器带上的值（`/model` 用新模型的默认强度）。
- 普通会话与可继续（`continuable`）子代理会话均可使用，不可继续的子代理会话不显示此命令，和 `/model` 一致。
- 顺带修正 DSH 的一个问题：`/model`、`/effort` 等选择框关闭后，输入框光标会跳到开头。装上本插件后光标回到原来的位置；点击文字时仍按点击位置放光标。

配合 [dsh-vim-menu-keys](../vim-menu-keys) 可以用 `Ctrl-n`/`Ctrl-p` 移动。

## 安装

```sh
dsh plugin --profile web add @shellraining/dsh-effort-picker
```

`desktop` profile 使用应用内插件管理器，或退出桌面应用后使用随应用分发的 Desktop CLI。

## 本地开发

```sh
pnpm --filter @shellraining/dsh-effort-picker build
```

需要即时预览时，按仓库 [质量与验证](../../docs/quality.md) 中“本地链接与即时预览”一节把 profile 链接到本目录。

## 实现与兼容性

依据 DSH `0.2.3-alpha.2` 的源码实现，并按 `0.3.0-rc.3` 核对过，宿主接口集中在 [src/host.ts](src/host.ts)：

| 依赖 | 用途 |
| --- | --- |
| `ctx.commandUi.register` | 注册 `/effort` 选择框。 |
| `ctx.commandUi.popupFor(scope).open` | 换模型后主动打开选择框。`popupFor` 在公开契约里返回 `unknown`，这里按实现中的控制器结构调用，上游改动时最可能在这里失效。 |
| `ctx.modelDirectories.directoryFor` | 读取模型目录与当前选择，提交 `select`。`pending` 字段用来区分本页面发起的选择。 |
| `ctx.sessions.list`、`scope` 与 `subagentAddress` | 跟踪所有当前活跃且可选择模型（含 `continuable` 子代理）的会话作用域，覆盖主视图与右栏会话。 |
| 编辑器根元素上的 `__lexicalEditor` | 修正光标用。输入框被代码重新聚焦时，在 `focusin` 里先调用编辑器的 `focus()`，让 Lexical 按自己记住的选区放回光标。读不到这个字段时什么也不做。 |
| 输入框模型菜单的 DOM | 宿主没有打开该菜单某一页的接口，这里按 DOM 操作：优先在对应会话的 `[data-conversation-session]` 容器内定位带 `data-selection-focus` 的菜单按钮，插件点击按钮，再点根页第二行“思考强度”。菜单结构改动时这一步会静默失效，只是不再自动进入二级页。 |

主视图与右栏会话（如侧聊或右栏打开的 `continuable` 子代理）切换模型时，都会在各自的输入框弹出思考强度选择，互不串栏。

人工验收：分别用 `/model` 和输入框模型菜单切换到有多档强度的模型，确认前者弹出列表、后者回到菜单的“思考强度”页，当前值打勾、选定后输入框模型位显示新强度；切到只有一档的模型确认不弹；用 `/effort` 单独改强度确认不会再次弹出；停用插件后确认 `/effort` 消失。

## 许可

MIT
