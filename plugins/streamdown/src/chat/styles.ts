/**
 * Layout of the official assistant message and reasoning row, ported from
 * ui-chat 0.2.3-alpha.2 `AssistantMarkdown.module.css` and
 * `ReasoningRow.module.css` (MIT, Copyright (c) 2026 DeepSeek) with the
 * CSS-module classes renamed to `dsh-sd-*`; the wide-table rules follow
 * 0.3.0-rc.1, which dropped the transcript breakout and its query container.
 * Re-diff on every DSH upgrade.
 */
export const CHAT_CSS = `
.dsh-sd-root {
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  color: var(--dsw-alias-label-primary);
  flex-direction: column;
  display: flex;
}
.dsh-sd-body { --dsh-assistant-block-gap: 16px; flex-direction: column; gap: var(--dsh-assistant-block-gap); display: flex; }
[data-chat-group-part="reasoning"] .dsh-sd-body { --dsh-assistant-block-gap: 4px; }
/* Replies keep wide tables in the column with native scrolling and no hover reveal padding. */
.dsh-sd-body > :where(:not(.dsh-sd-reasoning)) .md-table-wide { overflow-x: auto; padding-bottom: 0; }
.dsh-sd-body > :where(:not(.dsh-sd-reasoning)) .md-table-wide > table { width: auto; max-width: none; }
.dsh-sd-body > :where(:not(.dsh-sd-reasoning)) .md-table-wide > table th:last-child { padding-right: 0; }
.dsh-sd-body > [data-turn-process-inline][hidden],
.dsh-sd-body > .dsh-sd-reasoning:empty { margin-bottom: calc(-1 * var(--dsh-assistant-block-gap)); }
.dsh-sd-stopped {
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-tertiary);
  align-self: flex-start;
  padding: 0 6px;
  font-size: 11px;
  line-height: 18px;
}
.dsh-sd-think { flex-direction: column; display: flex; }
/* Plugin addition: content leaving through disclosureMotion's exit ghost
   ([data-sd-exit]) must stay visible until it has folded. */
.dsh-sd-think:not([data-expanded]):not(:has([data-sd-exit])) {
  contain: size layout;
  height: calc(24px + var(--dsh-content-font-delta, 0px));
}
.dsh-sd-think-row { overflow: hidden; }
.dsh-sd-think[data-expanded] [data-open] [data-disclosure-header] {
  z-index: 1;
  background: var(--dsw-alias-bg-base);
  position: sticky;
  top: 0;
}
.dsh-sd-think-leading { flex-shrink: 0; }
.dsh-sd-think-title { font-weight: 400; }
.dsh-sd-think-separator {
  background: var(--dsw-alias-label-caption);
  border-radius: 1px;
  flex: none;
  width: 2px;
  height: 2px;
  margin: 0 8px;
}
.dsh-sd-think-summary {
  min-width: 0;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  white-space: nowrap;
  flex: auto;
  overflow: hidden;
}
.dsh-sd-think-summary-text { text-overflow: ellipsis; display: block; overflow: hidden; }
.dsh-sd-think-summary[data-streaming] { mask-image: linear-gradient(90deg, #000 calc(100% - 48px), #0000); }
@keyframes dsh-sd-summary-in {
  from { opacity: .65; }
  to { opacity: 1; }
}
.dsh-sd-think-summary[data-streaming] .dsh-sd-think-summary-text {
  text-overflow: clip;
  overflow: visible;
  animation: dsh-sd-summary-in 140ms ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-sd-think-summary[data-streaming] .dsh-sd-think-summary-text { animation: none; }
}
.dsh-sd-think:not([data-preview]) .dsh-sd-think-separator,
.dsh-sd-think:not([data-preview]) .dsh-sd-think-summary { display: none; }
.dsh-sd-think-body { padding: 4px 0 4px calc(22px + var(--dsh-content-font-delta, 0px)); min-width: 0; }
.dsh-sd-visually-hidden {
  clip: rect(0 0 0 0);
  white-space: nowrap;
  width: 1px;
  height: 1px;
  position: absolute;
  overflow: hidden;
  -webkit-user-select: none;
  user-select: none;
}
`;
