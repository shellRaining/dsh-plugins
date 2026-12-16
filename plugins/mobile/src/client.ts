import { installGestures, type SidebarToggle } from './gesture.ts';
import { css } from './style.ts';

interface ClientContext {
  layout: unknown;
  effect(factory: () => () => void, label: string): void;
}

export const name = 'mobile';
export const inject = ['layout'];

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
  }, 'mobile: push drawer');

  const layout = connectLayout(ctx.layout);
  if (!layout) {
    console.warn('[mobile] ctx.layout.toggleSidebar is unavailable; swipe gestures disabled.');
    return;
  }
  ctx.effect(() => installGestures(layout), 'mobile: drawer swipe');
}
