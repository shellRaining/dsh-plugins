// 在弹出的列表里用 Ctrl-n / Ctrl-p（以及 Ctrl-j / Ctrl-k）上下移动，和 Neovim 补全菜单一致。
// 做法是把按键换成同一位置的 ↓ / ↑，交给各个菜单原有的键盘处理，不碰它们的状态。

export const name = 'vim-menu-keys';
export const inject: string[] = [];

const ARROWS: Readonly<Record<string, 'ArrowDown' | 'ArrowUp'>> = {
  n: 'ArrowDown', j: 'ArrowDown', p: 'ArrowUp', k: 'ArrowUp',
};

// 焦点在菜单、列表、菜单搜索框里，或者在已展开菜单/列表的触发按钮上。
// 模型菜单的搜索框不在 data-menu-popup 内，靠 aria-controls 认出；DSH 0.4 插件管理页的独立搜索框也是 role="searchbox"，但没有 aria-controls。
const IN_LIST = '[role="menu"], [data-menu-popup], [role="listbox"], [role="searchbox"][aria-controls], [aria-haspopup="menu"][aria-expanded="true"], [aria-haspopup="listbox"][aria-expanded="true"]';
const OPEN_MENU = '[role="menu"]:not([aria-hidden="true"]), [data-menu-popup]:not([aria-hidden="true"])';

/** 焦点所在位置有展开的列表。`/`、`@` 与命令选择框靠可见 listbox 判断；未标 aria-expanded 的菜单触发按钮靠可见 menu 判断。 */
function listOpen(focused: Element): boolean {
  if (focused.closest(IN_LIST) !== null) return true;
  for (const listbox of document.querySelectorAll('[role="listbox"]:not([aria-hidden="true"])')) {
    if (listbox.getClientRects().length > 0) return true;
  }
  if (focused.closest('button, [role="button"], [aria-haspopup]') !== null) {
    for (const menu of document.querySelectorAll(OPEN_MENU)) {
      if (menu.getClientRects().length > 0) return true;
    }
  }
  return false;
}

function onKeyDown(event: KeyboardEvent): void {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
  const arrow = ARROWS[event.key.toLowerCase()];
  const focused = document.activeElement;
  if (arrow === undefined || focused === null || focused === document.body || !listOpen(focused)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  // 合成事件不带 ctrlKey，不会再进这里。
  focused.dispatchEvent(new KeyboardEvent('keydown', {
    key: arrow, code: arrow, bubbles: true, cancelable: true, composed: true, repeat: event.repeat,
  }));
}

interface ClientContext {
  effect(factory: () => () => void, label: string): void;
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    window.addEventListener('keydown', onKeyDown, true);
    return () => { window.removeEventListener('keydown', onKeyDown, true); };
  }, `${name}: keydown`);
}
