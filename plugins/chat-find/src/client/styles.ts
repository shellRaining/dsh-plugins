// Bar and highlight styles. Colors, corners and shadow come from DSH theme
// tokens, so light/dark switching and dsh-fluent-theme's Win10 shapes follow
// automatically; with its Win10 mode on, the bar takes the acrylic of the
// theme's other transient surfaces. Class names are prefixed `cf-`.
import { highlightCss } from './page.ts';

export const barCss = `
.cf-bar {
  position: fixed;
  /* Above floating sidebar panes (60), below menus and dialogs (100 and up). */
  z-index: 65;
  top: 56px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 2px;
  box-sizing: border-box;
  width: min(360px, calc(100% - 32px));
  height: 40px;
  padding: 0 4px 0 12px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  box-shadow: var(--dsw-shadow-lv2);
  font-size: 14px;
  line-height: 20px;
}
/* Win10 text fields mark focus with an accent line along the bottom edge. */
.cf-bar::after {
  content: "";
  position: absolute;
  inset: auto -1px -1px;
  height: 2px;
  background: var(--dsw-alias-brand-primary);
  opacity: 0;
  pointer-events: none;
}
.cf-bar:focus-within::after { opacity: 1; }
@supports (backdrop-filter: blur(1px)) {
  body[data-acrylic-fluent] .cf-bar {
    background: var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-2));
    backdrop-filter: var(--dsw-menu-backdrop-filter, blur(24px));
  }
}
@media (prefers-reduced-motion: no-preference) {
  .cf-bar { animation: cf-open 167ms cubic-bezier(0.1, 0.9, 0.2, 1); }
}
@keyframes cf-open {
  from { opacity: 0; transform: translateY(-8px); }
}
.cf-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
}
.cf-input::placeholder { color: var(--dsw-alias-label-caption); }
.cf-count {
  flex: none;
  padding: 0 6px;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cf-older { flex: none; font-size: 12px; }
.cf-note { width: auto; padding: 0 12px; font-size: 12px; color: var(--dsw-alias-label-secondary); pointer-events: none; }
${highlightCss()}
`;
