/**
 * Visual parity with the host Markdown sheet: ui-primitives
 * `MarkdownText.module.css` 0.4.0-rc.2 (MIT, Copyright (c) 2026 DeepSeek),
 * body and compact variants, with the CSS-module classes renamed to `dsh-sd-*`.
 * Inline code stays `display: inline` with cloned box decoration (plugin
 * change) so streamed characters wrap and fade inside the chip.
 * Re-diff this block against the host sheet on every DSH upgrade.
 */
export const MARKDOWN_CSS = `
.dsh-sd-md {
  min-width: 0;
  overflow-wrap: anywhere;
  font: var(--dsw-font-markdown-base);
  color: var(--dsw-alias-label-primary);
  --md-image-gap: 8px;
  --dsl-markdown-image-half-gap: var(--md-image-gap);
  --dsl-markdown-paragraph-gap: 16px;
}
.dsh-sd-md strong { font-weight: 600; }
.dsh-sd-md h1 { font: var(--dsw-font-markdown-h1); margin: 32px 0 16px; }
.dsh-sd-md h2 { font: var(--dsw-font-markdown-h2); margin: 32px 0 16px; }
.dsh-sd-md h3 { font: var(--dsw-font-markdown-h3); margin: 32px 0 16px; }
.dsh-sd-md h4 { font: var(--dsw-font-markdown-h4); margin: 16px 0; }
.dsh-sd-md :where(h5, h6) { font: var(--dsw-font-markdown-base-strong); margin: 16px 0; }
.dsh-sd-md :where(h1, h2, h3, h4, h5, h6) strong { font-weight: inherit; }
.dsh-sd-md p { margin: 16px 0; }
.dsh-sd-md :where(h4, h5, h6) + :where(ul, ol) { margin-top: 8px; }
.dsh-sd-md :where(h4):has(+ :where(ul, ol)),
.dsh-sd-md :where(h5):has(+ :where(ul, ol)),
.dsh-sd-md :where(h6):has(+ :where(ul, ol)) { margin-bottom: 8px; }
.dsh-sd-md a,
.dsh-sd-md .dsh-sd-file-link {
  color: var(--dsw-alias-link);
  font-weight: 500;
  transition: box-shadow var(--ds-transition-duration) var(--ds-ease-in-out);
  position: relative;
  text-decoration: none;
  border-left: 3px solid rgb(255 255 255 / 0);
  border-right: 3px solid rgb(255 255 255 / 0);
  border-top: 2px solid rgb(255 255 255 / 0);
  border-bottom: 2px solid rgb(255 255 255 / 0);
  margin-left: -3px;
  margin-right: -3px;
  -webkit-user-drag: none;
  -webkit-user-select: text;
  user-select: text;
}
.dsh-sd-md a:focus {
  outline: none;
  text-decoration: underline dotted var(--dsw-alias-link);
  text-underline-offset: 3px;
}
@media (hover: hover) {
  .dsh-sd-md a:hover {
    outline: none;
    text-decoration: underline dotted var(--dsw-alias-link);
    text-underline-offset: 3px;
  }
}
.dsh-sd-md a[aria-disabled] { text-decoration: none; cursor: default; }
.dsh-sd-md a:focus-visible,
.dsh-sd-file-mention:focus-visible {
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.dsh-sd-link-icon {
  flex: none;
  width: 1.1em;
  height: 1.1em;
  vertical-align: calc(0.5cap - 0.55em);
  margin-inline: 0.25em 0.125em;
}
.dsh-sd-md code .dsh-sd-link-icon { margin-inline-start: 0; }
.dsh-sd-md :where(ul, ol) { margin: 16px 0; padding-left: 18px; }
.dsh-sd-md li:not(:first-child) { margin-top: 6px; }
.dsh-sd-md li > :where(ul, ol) { margin-top: 4px; }
.dsh-sd-md li::marker { line-height: 24px; color: var(--dsw-alias-label-secondary); }
.dsh-sd-md :where(ul, ol) ol { list-style-position: inside; padding-left: 0; }
.dsh-sd-md :where(ul, ol) ol li p { display: inline; }
.dsh-sd-md li > p { margin: 8px 0; }
.dsh-sd-md li > *:first-child { margin-top: 0; }
.dsh-sd-md li > *:last-child:not(.md-code-block, .dsh-sd-fence-seat) { margin-bottom: 0; }
.dsh-sd-md hr {
  display: block;
  border: none;
  height: 0.5px;
  margin: 32px 0;
  background: var(--dsw-alias-border-l2);
}
.dsh-sd-md blockquote {
  border-left: 2px solid var(--dsw-alias-label-caption);
  margin: 16px 0 0;
  padding-left: 14px;
}
.dsh-sd-md pre { margin: 16px 0; font-family: var(--ds-font-family-code); overflow: auto; }
.dsh-sd-md :not(pre) > code {
  display: inline;
  box-sizing: border-box;
  font: var(--dsw-font-markdown-code);
  font-family: var(--ds-font-family-code);
  font-size: 0.875em !important;
  background-color: var(--dsw-alias-markdown-inline-code);
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  padding: 1px 5px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}
.dsh-sd-md :where(h1, h2, h3, h4, h5, h6) code { font: inherit; font-family: var(--ds-font-family-code); }
.dsh-sd-md .katex-display { max-width: 100%; overflow-x: auto; overflow-y: hidden; }
.dsh-sd-md input[type='checkbox'] { margin: 0 8px 0 0; accent-color: var(--dsw-alias-label-secondary); }
.dsh-sd-table-scroll { max-width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }
.dsh-sd-table-scroll:where(.md-table-wide:focus-visible) { overflow-x: scroll; }
@media (hover: hover) {
  .dsh-sd-table-scroll:where(.md-table-wide:not(:hover, :focus-visible)) { overflow-x: hidden; padding-bottom: var(--dsh-scrollbar-width, 5px); }
  .dsh-sd-table-scroll:where(.md-table-wide:hover) { overflow-x: scroll; }
}
.dsh-sd-table-scroll:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.dsh-sd-table-scroll table { border-collapse: collapse; width: max-content; max-width: max-content; }
.dsh-sd-table-fill table { width: 100%; max-width: none; }
.dsh-sd-table-scroll th {
  text-align: start;
  padding: 10px 16px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3);
  border-top: none;
  font: var(--dsw-font-markdown-table-head);
  max-width: 320px;
  max-width: min(30vw, 320px);
  min-width: 100px;
}
.dsh-sd-table-scroll td {
  padding: 10px 16px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
  font: var(--dsw-font-markdown-table);
  max-width: 320px;
  max-width: min(30vw, 320px);
  min-width: 100px;
}
.dsh-sd-table-scroll th:first-child,
.dsh-sd-table-scroll td:first-child { padding-left: 0; }
.dsh-sd-table-scroll td:last-child { padding-right: 0; }
.dsh-sd-table-scroll table code { font-size: 11px; }
.dsh-sd-md > *:first-child,
.dsh-sd-md p:first-child { margin-top: 0 !important; }
.dsh-sd-md > *:last-child,
.dsh-sd-md p:last-child { margin-bottom: 0 !important; }
.dsh-sd-image-alt { color: var(--dsw-alias-label-tertiary); font-style: italic; }
.dsh-sd-image {
  display: block;
  width: auto;
  max-width: 100%;
  height: auto;
  margin: 0;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-base);
  object-fit: contain;
}
.dsh-sd-file-mention {
  margin: 0;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-weight: 500;
  color: var(--dsw-alias-link);
  text-decoration: none;
  cursor: pointer;
  -webkit-user-select: text;
  user-select: text;
}
.dsh-sd-file-link { max-width: 100%; text-align: inherit; }
.dsh-sd-file-mention:focus {
  outline: none;
  text-decoration: underline dotted var(--dsw-alias-link);
  text-underline-offset: 3px;
}
@media (hover: hover) {
  .dsh-sd-file-mention:hover {
    outline: none;
    text-decoration: underline dotted var(--dsw-alias-link);
    text-underline-offset: 3px;
  }
}
.dsh-sd-image-button {
  display: inline-block;
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  vertical-align: middle;
  cursor: zoom-in;
}
.dsh-sd-image-button .dsh-sd-image { max-width: min(100%, 640px); max-height: 360px; }
.dsh-sd-image-button:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 3px;
}
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))) {
  --dsl-markdown-image-margin: var(--dsl-markdown-image-half-gap);
  margin-block: calc(-1 * var(--dsl-markdown-image-half-gap));
}
.dsh-sd-md p > .dsh-sd-image-button { margin-block: var(--dsl-markdown-image-margin, 0px); }
.dsh-sd-md:not(.dsh-sd-md-compact) li > * { --dsl-markdown-paragraph-gap: 8px; }
.dsh-sd-md:not(.dsh-sd-md-compact) blockquote > * { --dsl-markdown-paragraph-gap: 16px; }
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):first-child {
  margin-top: calc(-1 * var(--dsl-markdown-image-half-gap)) !important;
}
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):last-child {
  margin-bottom: calc(-1 * var(--dsl-markdown-image-half-gap)) !important;
}
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::before,
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::after {
  content: '';
  display: inline-block;
  width: 0;
  height: calc(1lh + var(--dsl-markdown-image-half-gap));
}
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::before { vertical-align: bottom; }
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::after { vertical-align: top; }
.dsh-sd-md:not(.dsh-sd-md-compact) .dsh-sd-table-scroll + p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))) {
  margin-top: calc(var(--dsl-markdown-paragraph-gap) - var(--dsl-markdown-image-half-gap));
}
.dsh-sd-md:not(.dsh-sd-md-compact) blockquote:has(+ p > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(+ p > :not(.dsh-sd-image-button))) {
  margin-bottom: var(--dsl-markdown-paragraph-gap);
}
.dsh-sd-md:not(.dsh-sd-md-compact) p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):has(+ .dsh-sd-table-scroll) {
  margin-bottom: calc(var(--dsl-markdown-paragraph-gap) - var(--dsl-markdown-image-half-gap));
}
.dsh-sd-md:not(.dsh-sd-md-compact) :is(.dsh-sd-fence-seat, .md-code-block) + p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))) {
  margin-top: max(calc(-1 * var(--dsl-markdown-image-half-gap)), calc(var(--dsl-markdown-paragraph-gap) - var(--dsl-markdown-image-half-gap) - 11px));
}
.dsh-sd-md li > p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):has(+ :is(ul, ol)) {
  margin-bottom: max(calc(-1 * var(--dsl-markdown-image-half-gap)), calc(var(--dsl-markdown-paragraph-gap) - var(--dsl-markdown-image-half-gap) - 4px));
}
.dsh-sd-md p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):has(+ p > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(+ p > :not(.dsh-sd-image-button))) {
  margin-bottom: calc(var(--dsl-markdown-paragraph-gap) - var(--dsl-markdown-image-half-gap));
}
.dsh-sd-md blockquote:has(> p:first-child > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> p:first-child > :not(.dsh-sd-image-button))),
.dsh-sd-md li:not(:where(ul, ol) ol li):has(> p:first-child > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> p:first-child > :not(.dsh-sd-image-button))) {
  padding-top: 1px;
}
.dsh-sd-md blockquote:has(> p:last-child > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> p:last-child > :not(.dsh-sd-image-button))),
.dsh-sd-md li:not(:where(ul, ol) ol li):has(> p:last-child > .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> p:last-child > :not(.dsh-sd-image-button))) {
  padding-bottom: 1px;
}
.dsh-sd-md :is(blockquote, li) > p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):first-child {
  margin-top: calc(-1 * var(--dsl-markdown-image-half-gap) - 1px) !important;
}
.dsh-sd-md :is(blockquote, li) > p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button))):last-child {
  margin-bottom: calc(-1 * var(--dsl-markdown-image-half-gap) - 1px) !important;
}
.dsh-sd-md :where(ul, ol) ol li p > .dsh-sd-image-button { margin-block: 0; }
.dsh-sd-md :where(ul, ol) ol li p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::before,
.dsh-sd-md :where(ul, ol) ol li p:has(> .dsh-sd-image-button ~ .dsh-sd-image-button):not(:has(> :not(.dsh-sd-image-button)))::after {
  content: none;
}
.dsh-sd-preview-frame {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 180px;
  overflow: hidden;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-base);
}
.dsh-sd-preview-image { width: 100%; height: 100%; min-height: 0; object-fit: contain; opacity: 0; }
.dsh-sd-preview-image[data-ready] { opacity: 1; }
.dsh-sd-preview-status {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-sd-preview-name {
  display: block;
  margin-top: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
/* Compact reasoning follows the host's secondary typography. */
.dsh-sd-md-compact {
  max-width: 100%;
  --md-image-gap: 2px;
  --dsl-markdown-image-half-gap: var(--md-image-gap);
  --dsl-markdown-paragraph-gap: 4px;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  color: var(--dsw-alias-label-tertiary);
}
.dsh-sd-md-compact :is(h1, h2, h3, h4, h5, h6) {
  margin: 8px 0 4px;
  font: inherit;
  font-weight: 600;
  color: inherit;
}
.dsh-sd-md-compact :is(p, ul, ol, blockquote) { margin: 4px 0; }
.dsh-sd-md-compact li:not(:first-child) { margin-top: 2px; }
.dsh-sd-md-compact li > p { margin: 4px 0; }
.dsh-sd-md-compact li::marker { line-height: inherit; color: inherit; }
.dsh-sd-md-compact blockquote { padding-left: 8px; }
.dsh-sd-md-compact hr { margin: 8px 0; }
.dsh-sd-md-compact a,
.dsh-sd-md-compact .dsh-sd-file-mention { font-weight: inherit; color: inherit; text-decoration: underline dotted; }
.dsh-sd-md-compact a:focus,
.dsh-sd-md-compact .dsh-sd-file-mention:focus { text-decoration-color: currentColor; }
@media (hover: hover) {
  .dsh-sd-md-compact a:hover,
  .dsh-sd-md-compact .dsh-sd-file-mention:hover { text-decoration-color: currentColor; }
}
.dsh-sd-md-compact :not(pre) > code {
  display: inline;
  font: inherit;
  font-family: var(--ds-font-family-code);
  font-size: 1em !important;
  border-radius: var(--dsw-radius-xs);
  padding: 0 3px;
  box-decoration-break: clone;
}
.dsh-sd-md.dsh-sd-md-compact .md-code-block { margin: 4px 0; color: inherit; }
.dsh-sd-md-compact .md-code-block > div:has(> [data-code-block-banner]) { position: static; z-index: auto; }
.dsh-sd-md-compact pre,
.dsh-sd-md-compact pre :is(code, span) { color: inherit !important; }
.dsh-sd-md.dsh-sd-md-compact .dsh-sd-table-scroll {
  width: 100%;
  max-width: 100%;
  margin: 4px 0;
  padding-left: 0;
}
.dsh-sd-md-compact :is(th, td) { padding: 4px 8px; font: inherit; }
.dsh-sd-md-compact th { font-weight: 600; }
.dsh-sd-md-compact .katex { font-size: 1em; }
.dsh-sd-md-compact p:has(.katex),
.dsh-sd-md-compact h1:has(.katex),
.dsh-sd-md-compact h2:has(.katex),
.dsh-sd-md-compact h3:has(.katex),
.dsh-sd-md-compact h4:has(.katex),
.dsh-sd-md-compact h5:has(.katex),
.dsh-sd-md-compact h6:has(.katex),
.dsh-sd-md-compact ul:has(.katex),
.dsh-sd-md-compact ol:has(.katex) {
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 1px;
}
.dsh-sd-md-compact .katex-display { margin: 4px 0; }
.dsh-sd-fence-seat { margin: 16px 0; }
.dsh-sd-fence-seat:not(:last-child) { margin-bottom: 11px; }
.dsh-sd-md.dsh-sd-md-compact .dsh-sd-fence-seat { margin: 4px 0; }
.dsh-sd-md .dsh-sd-fence-seat :is(.md-code-block, .katex-display) { margin-block: 0; }
/* Plugin addition: TeX that has not parsed yet while its block streams. */
.dsh-sd-math-pending { color: var(--dsw-alias-label-tertiary); white-space: pre-wrap; }
`;
