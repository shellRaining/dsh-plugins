// 非公开宿主结构集中在这里，对应 DSH 0.3 和 0.4 的 @deepseek-ai/dsh-client-ui-layout AppFrame。
// 抽屉模式（视口窄于 768px）下，框架的直接子元素依次是：遮罩、左栏、中栏、右栏、底栏、浮层、左上角按钮区。
// 结构对不上时返回 null，插件只是不起作用，不影响宿主自己的开关。

/** 写在框架上的抽屉宽度，推开样式用它决定右移距离。 */
export const WIDTH_VAR = '--dsh-mobile-drawer-width';

/** 手机：触摸屏，并且窄于宿主的抽屉断点 768px。精简样式、手势和短占位文字都以此为准。 */
export const PHONE_QUERY = '(pointer: coarse) and (max-width: 767.98px)';

export interface Drawer {
  frame: HTMLElement;
  sidebar: HTMLElement;
  mask: HTMLElement;
  /** 侧栏打开时一起右移的元素：中栏、右栏、底栏和左上角按钮区。 */
  pushed: HTMLElement[];
  /** 找到时侧栏是否打开。 */
  open: boolean;
}

export function findDrawer(): Drawer | null {
  const mask = document.querySelector<HTMLElement>('[data-sidebar-drawer] > [data-sidebar-mask]');
  const frame = mask?.parentElement;
  const sidebar = mask?.nextElementSibling;
  const center = sidebar?.nextElementSibling;
  if (!mask || !frame || !(sidebar instanceof HTMLElement) || !(center instanceof HTMLElement)) return null;
  if (!center.nextElementSibling?.hasAttribute('data-rightbar-col')) return null;
  // 右栏全屏时盖住整个框架，不在它下面开合侧栏。
  if (frame.hasAttribute('data-rightbar-fullscreen')) return null;
  const rest = frame.querySelectorAll<HTMLElement>(
    ':scope > :is([data-rightbar-col], [data-shell-bottom], [data-shell-leading])',
  );
  return { frame, sidebar, mask, pushed: [center, ...rest], open: !frame.hasAttribute('data-sidebar-collapsed') };
}

/** 宿主把抽屉宽度内联在左栏上（默认 280px，最多视口宽度减 48px）。读内联值不触发布局。 */
export function drawerWidth(drawer: Drawer): number {
  const width = Number.parseFloat(drawer.sidebar.style.width) || drawer.sidebar.offsetWidth;
  return Number.isFinite(width) && width > 0 ? width : 0;
}
