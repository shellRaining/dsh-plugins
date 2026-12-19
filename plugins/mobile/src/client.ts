import { installActionsToggle } from './actions.ts';
import { installChangedFilesToggle } from './files.ts';
import { installGestures, type SidebarToggle } from './gesture.ts';
import { registerPlaceholder, type PlaceholderContext } from './placeholder.ts';
import { installStatusBarFill } from './statusbar.ts';
import { css } from './style.ts';

interface ClientContext extends PlaceholderContext {
  layout: unknown;
}

export const name = 'mobile';
export const inject = ['layout', 'slots', 'locale'];

function connectLayout(layout: unknown): SidebarToggle | null {
  if (typeof layout !== 'object' || layout === null || !('toggleSidebar' in layout)) return null;
  const toggle = layout.toggleSidebar;
  if (typeof toggle !== 'function') return null;
  return { toggleSidebar() { toggle.call(layout); } };
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.dshMobile = '';
    style.textContent = css;
    document.head.append(style);
    return () => { style.remove(); };
  }, 'mobile: styles');
  ctx.effect(installActionsToggle, 'mobile: user message actions on tap');
  ctx.effect(installChangedFilesToggle, 'mobile: changed files on tap');
  ctx.effect(installStatusBarFill, 'mobile: status bar fill');
  registerPlaceholder(ctx);

  const layout = connectLayout(ctx.layout);
  if (!layout) {
    console.warn('[mobile] ctx.layout.toggleSidebar is unavailable; swipe gestures disabled.');
    return;
  }
  ctx.effect(() => installGestures(layout), 'mobile: drawer swipe');
}
