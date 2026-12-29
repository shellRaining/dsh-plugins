# dsh-vim-menu-keys

在 DSH 的弹出列表里用 Neovim 补全菜单的键位上下移动。

## 使用

| 按键 | 作用 |
| --- | --- |
| `Ctrl-n` / `Ctrl-j` | 下一项，等同 `↓` |
| `Ctrl-p` / `Ctrl-k` | 上一项，等同 `↑` |

生效位置：

- `/model`、`/effort`、`/permission` 等命令选择框。
- 输入框的 `/` 和 `@` 补全菜单。
- 输入框的模型菜单与权限模式菜单，包括模型列表和强度列表。
- 其他弹出菜单（焦点在 `role="menu"` / `data-menu-popup` 内，或停留在触发按钮上且菜单已展开）。

页面上没有展开的列表时不拦截，输入框里 `Ctrl-k` 删到行尾、`Ctrl-p` 上一行等 macOS 原生编辑键照常工作。输入法组合中的按键不处理。

## 安装

```sh
dsh plugin --profile web add @shellraining/dsh-vim-menu-keys
```

`desktop` profile 使用应用内插件管理器，或退出桌面应用后使用随应用分发的 Desktop CLI。

## 实现与限制

插件在捕获阶段把上述按键换成发给焦点元素的 `↓`/`↑` 事件，由各菜单原有的键盘处理负责移动，不读写菜单状态。判断“有展开的列表”依据 ARIA 与宿主菜单属性：焦点在 `role="menu"`、`data-menu-popup`、`role="listbox"`、带 `aria-controls` 的 `role="searchbox"` 或带 `aria-haspopup="menu"|"listbox"` 且 `aria-expanded="true"` 的元素内，页面上有可见的 `role="listbox"`，或者焦点在按钮上且页面有可见的 `role="menu"` / `data-menu-popup`。普通折叠面板按钮（无 `aria-haspopup` 的 `aria-expanded="true"`）和不属于菜单的搜索框（无 `aria-controls`，比如 DSH 0.4 插件管理页的搜索框）不会误拦截。上游改了这些语义属性时需要重新核对。

- Windows 和 Linux 上 `Ctrl` 是 DSH 的主修饰键，`Ctrl-n`、`Ctrl-k` 等已绑定的快捷键会先被桌面端原生拦截，本插件收不到。macOS 不受影响。
- 菜单若只认可信事件（`isTrusted`），合成的方向键不会生效；DSH `0.2.3-alpha.2` 到 `0.4.0-rc.2` 的上述菜单都不检查这一点。

## 许可

MIT
