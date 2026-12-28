// Palette and settings styles. Only DSH theme tokens are used for color, so
// light/dark switching and custom themes follow automatically. Class names are
// prefixed `sf-` to stay out of the host's way.
import { highlightCss } from './locate.ts';

export const paletteCss = `
[role="dialog"].sf-dialog {
  width: min(980px, 100%);
  height: min(620px, 100%);
  padding: 0;
  gap: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
}
/* With dsh-fluent-theme's Win10 mode on, take the acrylic its other transient
   surfaces use; without it the dialog keeps the host's own fill. */
@supports (backdrop-filter: blur(1px)) {
  body[data-acrylic-fluent] [role="dialog"].sf-dialog {
    background: var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-2));
    backdrop-filter: var(--dsw-menu-backdrop-filter, blur(24px));
  }
}

.sf-head { position: relative; flex: none; display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 12px 0 20px; }
.sf-head::after { content: ""; position: absolute; inset: auto 0 0; height: 2px; background: var(--dsw-alias-brand-primary); }
.sf-head > svg { flex: none; color: var(--dsw-alias-label-secondary); }
.sf-input {
  flex: 1; min-width: 0; border: 0; outline: none; background: transparent; padding: 0;
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 20px; font-weight: 300; line-height: 28px;
}
.sf-input::placeholder { color: var(--dsw-alias-label-caption); }
.sf-note { flex: 0 1 auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-caption); }
.sf-note b { font-weight: 600; color: var(--dsw-alias-label-secondary); }
.sf-note[data-error] { color: var(--dsw-alias-state-error-primary); }

/* Win10 indeterminate progress: dots that rush in, drift through the middle and rush out. */
.sf-progress { position: absolute; inset: auto 0 -1px; height: 4px; overflow: hidden; pointer-events: none; }
.sf-progress > span { position: absolute; inset: 0; animation: sf-dots 2.6s infinite; opacity: 0; }
.sf-progress > span::before { content: ""; position: absolute; left: 0; top: 0; width: 4px; height: 4px; border-radius: 50%; background: var(--dsw-alias-label-primary); }
.sf-progress > span:nth-child(2) { animation-delay: .14s; }
.sf-progress > span:nth-child(3) { animation-delay: .28s; }
.sf-progress > span:nth-child(4) { animation-delay: .42s; }
.sf-progress > span:nth-child(5) { animation-delay: .56s; }
@keyframes sf-dots {
  0% { transform: translateX(0); opacity: 0; animation-timing-function: cubic-bezier(.1, .9, .2, 1); }
  8% { opacity: 1; }
  40% { transform: translateX(46%); animation-timing-function: linear; }
  60% { transform: translateX(54%); animation-timing-function: cubic-bezier(.7, 0, 1, .5); }
  92% { opacity: 1; }
  100% { transform: translateX(100%); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) { .sf-progress { display: none; } }

.sf-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 11fr) minmax(0, 9fr); }
.sf-list { overflow-y: auto; padding: 0 4px 8px; }
.sf-preview { display: flex; flex-direction: column; min-height: 0; background: var(--dsw-alias-bg-layer-1); }
.sf-p-head { flex: none; padding: 20px 24px 4px; }
.sf-p-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 24px 24px; }
@media (max-width: 760px) {
  .sf-body { grid-template-columns: minmax(0, 1fr); }
  .sf-preview { display: none; }
}

.sf-group { padding: 14px 16px 6px; font-size: 12px; line-height: 16px; font-weight: 600; color: var(--dsw-alias-label-caption); }
.sf-empty { padding: 20px 16px; font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.sf-empty p { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-caption); }
.sf-empty[data-error] { color: var(--dsw-alias-state-error-primary); }
.sf-hit {
  display: flex; flex-direction: column; justify-content: center; gap: 2px; width: 100%; min-height: 56px; padding: 8px 16px;
  border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.sf-hit:hover { background: var(--dsw-alias-interactive-bg-hover); }
.sf-hit[aria-selected="true"] { background: var(--dsw-alias-interactive-bg-active); }
.sf-line { display: flex; align-items: baseline; gap: 16px; min-width: 0; }
.sf-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 20px; }
.sf-when { flex: none; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-caption); }
.sf-sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.sf-hit[data-best] { min-height: 76px; }
.sf-hit[data-best] .sf-title { font-size: 16px; line-height: 22px; }
.sf-hit[data-best] .sf-sub { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.sf-hit[data-archived] .sf-title, .sf-hit[data-archived] .sf-sub { opacity: .55; }
/* Weight alone vanishes in single-weight fonts, so a neutral tint carries the match. */
.sf-mark { background: color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent); color: var(--dsw-alias-label-primary); font-weight: 600; border-radius: var(--dsw-radius-xs); }

.sf-p-title { font-size: 20px; line-height: 28px; font-weight: 400; word-break: break-word; }
.sf-p-meta { margin-top: 4px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-caption); }
.sf-p-actions { display: flex; gap: 8px; margin-top: 16px; }
.sf-p-actions > button { min-width: 96px; justify-content: center; }
.sf-p-section { margin: 24px 0 4px; font-size: 12px; line-height: 16px; font-weight: 600; color: var(--dsw-alias-label-caption); }
.sf-item { margin-left: -12px; padding: 8px 0 8px 10px; border-left: 2px solid transparent; }
.sf-item[data-focus] { border-left-color: var(--dsw-alias-brand-primary); }
.sf-item-head { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-caption); }
.sf-item-text { margin-top: 4px; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; }
.sf-item[data-focus] .sf-item-text { color: var(--dsw-alias-label-primary); }
.sf-item:not([data-focus]) .sf-item-text { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.sf-turn { padding: 8px 0; word-break: break-word; }
.sf-turn-prompt { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary); }
.sf-turn-response { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-caption); }
${highlightCss}
`;

export const settingsCss = `
.sf-settings-section { display: flex; flex-direction: column; gap: 10px; }
.sf-settings-heading { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.sf-settings-note { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.sf-settings-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.sf-settings-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sf-settings-label { font-size: 13px; color: var(--dsw-alias-label-primary); }
.sf-settings-divider { height: 1px; background: var(--dsw-alias-border-l1); margin: 10px 0; }
`;
