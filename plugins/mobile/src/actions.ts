import { PHONE_QUERY } from './host.ts';

// 手机上你发的消息下面的操作行（时间、复制、回溯）平时收起，点一下气泡显示，再点或点别处收起。
// 样式在 style.ts，这里只在被点的消息上切换标记，同一时间只展开一条。

/** 写在展开的那条消息（[data-chat-flow-kind="user"]）上。 */
export const ACTIONS_OPEN = 'data-dsh-mobile-actions';

/** 点在这些元素上是在操作它们本身，不切换操作行。 */
const INTERACTIVE = 'a, button, input, textarea, select, summary, label, [role="button"], [role="link"], [contenteditable]:not([contenteditable="false"])';

export function installActionsToggle(): () => void {
  const media = matchMedia(PHONE_QUERY);
  let open: Element | null = null;

  function show(row: Element | null): void {
    if (open && open !== row) open.removeAttribute(ACTIONS_OPEN);
    open = row;
    row?.setAttribute(ACTIONS_OPEN, '');
  }

  function onClick(event: MouseEvent): void {
    if (!media.matches || !(event.target instanceof Element)) return;
    const target = event.target;
    const row = target.closest('[data-chat-flow-kind="user"]');
    // 点展开着的操作行里的按钮时保持展开。
    if (row !== null && row === open && target.closest('[data-clock="start"]')) return;
    const onBubble = row !== null && target.closest('[data-message-bubble]') !== null
      && target.closest(INTERACTIVE) === null && document.getSelection()?.isCollapsed !== false;
    show(onBubble && row !== open ? row : null);
  }

  document.addEventListener('click', onClick, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    show(null);
  };
}
