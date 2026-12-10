// Palette and settings styles. Only DSH theme tokens are used for color, so
// light/dark switching and custom themes follow automatically. Class names are
// prefixed `sf-` to stay out of the host's way.
import { highlightCss } from './locate.ts';

export const paletteCss = `
[role="dialog"].sf-dialog {
  width: min(980px, 100%);
  height: min(660px, 100%);
  padding: 0;
  gap: 0;
  color: var(--dsw-alias-label-primary);
}
.sf-head { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.sf-input-row { display: flex; align-items: center; gap: 10px; }
.sf-input-row svg { flex: none; color: var(--dsw-alias-label-secondary); }
.sf-input {
  flex: 1; min-width: 0; border: 0; outline: none; background: transparent;
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 16px; line-height: 24px;
}
.sf-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .8; }
.sf-chips { display: flex; flex-wrap: wrap; gap: 6px; min-height: 0; }
.sf-chips:empty { display: none; }
.sf-chip {
  font-size: 12px; line-height: 20px; padding: 0 8px; border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary);
}
.sf-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 11fr) minmax(0, 9fr); }
.sf-list { overflow-y: auto; padding: 6px; border-right: 1px solid var(--dsw-alias-border-l1); }
.sf-preview { overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
@media (max-width: 760px) {
  .sf-body { grid-template-columns: minmax(0, 1fr); }
  .sf-preview { display: none; }
  .sf-list { border-right: 0; }
}
.sf-section { font-size: 12px; color: var(--dsw-alias-label-secondary); padding: 6px 10px 4px; }
.sf-empty { padding: 28px 12px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.sf-error { color: var(--dsw-alias-state-error-primary); }
.sf-hit { display: block; width: 100%; text-align: left; border: 0; background: transparent; color: inherit; font: inherit;
  padding: 8px 10px; border-radius: var(--dsw-radius-md, 8px); cursor: pointer; }
.sf-hit:hover { background: var(--dsw-alias-interactive-bg-hover); }
.sf-hit[aria-selected="true"] { background: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover)); }
.sf-hit[data-archived] .sf-title, .sf-hit[data-archived] .sf-snippet { opacity: .62; }
.sf-title { font-size: 14px; line-height: 20px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sf-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.sf-tag { padding: 0 6px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l2); font-size: 11px; line-height: 16px; }
.sf-tag[data-kind="archived"] { color: var(--dsw-alias-state-warn-primary); border-color: currentColor; }
.sf-snippets { display: flex; flex-direction: column; gap: 2px; margin-top: 4px; }
.sf-snippet { display: flex; gap: 6px; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-secondary); padding: 2px 4px; border-radius: 4px; }
.sf-snippet[data-current] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.sf-snippet-source { flex: none; min-width: 3em; color: var(--dsw-alias-label-secondary); opacity: .8; }
.sf-snippet-text { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.sf-mark { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent); color: inherit; border-radius: 2px; }
.sf-preview-title { font-size: 15px; font-weight: 600; line-height: 22px; }
.sf-item { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: var(--dsw-radius-md, 8px); }
.sf-item[data-focus] { background: var(--dsw-alias-interactive-bg-hover); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.sf-item-head { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.sf-item-text { font-size: 13px; line-height: 20px; white-space: pre-wrap; word-break: break-word; }
.sf-foot { display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 12px; color: var(--dsw-alias-label-secondary); }
.sf-foot-hints { display: flex; gap: 12px; flex-wrap: wrap; }
.sf-foot-status { margin-left: auto; white-space: nowrap; }
.sf-foot button { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; padding: 2px 6px; border-radius: 4px; }
.sf-foot button:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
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
