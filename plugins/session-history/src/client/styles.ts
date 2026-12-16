// 页面样式。颜色、圆角都取 DSH 设计变量，主题切换和第三方主题无需额外规则。
// 类名统一 shp- 前缀；输入框接管渲染在宿主会话组件里，所以样式挂在 document 上而不是组件内。
export const STYLE_ID = 'dsh-session-history';

export const CSS = `
.shp-root {
  --shp-top: 20px;
  container: shp / inline-size;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 14px;
  line-height: 22px;
}
html[data-platform='darwin'] .shp-root {
  --shp-top: calc(20px + var(--dsh-frame-top-clearance, 0px));
}
.shp-layout {
  display: grid;
  grid-template-columns: 248px minmax(300px, 380px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  width: 100%;
  height: 100%;
}
:where(.shp-layout) :where(h1, h2, h3, p) { margin: 0; }

/* ---- 分组栏 */
.shp-groups {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: .5px solid var(--dsw-alias-border-l2);
}
.shp-groups-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--shp-top) 16px 12px;
}
.shp-title { font-size: 20px; line-height: 28px; font-weight: 500; }
.shp-group-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding: 0 8px 16px;
  overflow-y: auto;
}
.shp-group-section {
  margin: 12px 8px 4px;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
}
.shp-group {
  box-sizing: border-box;
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 34px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.shp-group-icon { flex: none; color: var(--dsw-alias-label-secondary); }
.shp-group-text { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.shp-group-title, .shp-group-path, .shp-list-title, .shp-list-path, .shp-row-title, .shp-row-group, .shp-preview-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 路径放不下时省略开头：块方向设为 rtl，里面的路径本身用 bdi 保持从左到右。 */
.shp-path { direction: rtl; text-align: left; }
.shp-group-title { font-size: 13px; line-height: 20px; }
.shp-group-path { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.shp-group-count {
  flex: none;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}

/* ---- 会话列表 */
.shp-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: .5px solid var(--dsw-alias-border-l2);
}
.shp-list-head {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: var(--shp-top) 16px 10px;
}
.shp-list-titles { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 28px; }
.shp-list-title { font-size: 16px; line-height: 24px; font-weight: 500; }
.shp-list-path { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.shp-tabs { display: flex; flex-wrap: wrap; gap: 4px; }
.shp-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
.shp-tab[aria-checked='true'] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.shp-tab-count { font-size: 12px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }

.shp-search {
  -webkit-app-region: no-drag;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 4px 0 10px;
  border: .5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-tertiary);
  transition: border-color .15s;
  cursor: text;
}
.shp-search:focus-within { border-color: var(--dsw-alias-state-business-primary); }
.shp-search-compact { height: 30px; }
.shp-search input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}
.shp-search input::placeholder { color: var(--dsw-alias-label-tertiary); }
.shp-search input::-webkit-search-cancel-button { display: none; }

.shp-icon-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}

.shp-rows { flex: 1; min-height: 0; padding: 2px 8px 16px; overflow-y: auto; }
.shp-row-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.shp-row-button {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 8px 10px 8px 6px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* 行首 16px 状态位 + 6px 间距；第二行起缩进同样的 22px，与标题对齐。 */
.shp-row-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.shp-row-state {
  display: inline-flex;
  flex: none;
  align-self: center;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 22px;
  color: var(--dsw-alias-label-tertiary);
}
.shp-row-state[data-state='running'] { color: var(--dsw-alias-state-success-primary); }
.shp-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.shp-row-title { flex: 1; min-width: 0; font-size: 14px; line-height: 22px; }
.shp-row[data-archived] .shp-row-title { color: var(--dsw-alias-label-secondary); }
.shp-row-time { flex: none; margin-left: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.shp-row-group {
  min-width: 0;
  padding-left: 22px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.shp-row-snippet {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  padding-left: 22px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.shp-empty { margin: 24px 8px; text-align: center; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }
.shp-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.shp-group-list > .shp-hint { padding: 8px; }
.shp-more {
  display: block;
  width: 100%;
  height: 32px;
  margin-top: 8px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

/* ---- 预览 */
.shp-preview { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.shp-preview-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 320px;
  margin: auto;
  padding: 24px;
  text-align: center;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}
.shp-preview-inner { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.shp-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: var(--shp-top) 20px 12px;
  border-bottom: .5px solid var(--dsw-alias-border-l2);
}
.shp-back { display: none; }
/* 行高与按钮同为 30px，有无操作按钮时标题栏一样高，切换会话不跳动。 */
.shp-preview-title { flex: 1 1 240px; min-width: 0; font-size: 16px; line-height: 30px; font-weight: 500; }
.shp-preview-actions { display: flex; flex: none; gap: 8px; }
.shp-preview-body { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.shp-preview-body > .shp-empty { margin: auto; }

.shp-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 20px 0;
  padding: 6px 6px 6px 12px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-warn-primary), inset 0 0 0 .5px var(--dsw-alias-border-l2);
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.shp-notice > span { flex: 1; min-width: 0; }

/* ---- 按钮（页面与输入框接管共用） */
.shp-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
.shp-button:disabled { cursor: not-allowed; opacity: .4; }
.shp-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.shp-outline { box-shadow: inset 0 0 0 .5px var(--dsw-alias-border-l3); }
.shp-small { height: 26px; padding: 0 10px; font-size: 12px; }

@media (hover: hover) {
  .shp-group:hover, .shp-row-button:hover, .shp-more:hover, .shp-outline:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
  }
  .shp-icon-button:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
  .shp-tab:hover { color: var(--dsw-alias-label-primary); }
  .shp-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
}
.shp-group[aria-current='true'], .shp-row-button[aria-current='true'] {
  background: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover));
}
.shp-group:focus-visible, .shp-row-button:focus-visible, .shp-tab:focus-visible, .shp-button:focus-visible,
.shp-icon-button:focus-visible, .shp-more:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -2px;
}

/* ---- 已归档会话的输入框接管 */
.shp-composer {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 16px;
  width: var(--dsh-composer-card-max-width, calc(100% - 16px));
  max-width: 100%;
  margin: 0 auto 12px;
  padding: 10px 10px 10px 16px;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 .5px var(--dsw-alias-border-l3);
}
.shp-composer-text {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.shp-error-text { color: var(--dsw-alias-state-error-primary); }

/* ---- 窄窗口：预览替换列表；更窄时分组栏移到上方 */
@container shp (max-width: 1099px) {
  .shp-layout { grid-template-columns: 232px minmax(0, 1fr); }
  .shp-preview { display: none; }
  .shp-layout[data-preview-open] .shp-list { display: none; }
  .shp-layout[data-preview-open] .shp-preview { display: flex; }
  .shp-back { display: inline-flex; }
}
@container shp (max-width: 639px) {
  .shp-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 40%) minmax(0, 1fr); }
  .shp-groups { border-right: 0; border-bottom: .5px solid var(--dsw-alias-border-l2); }
  .shp-list { border-right: 0; }
  .shp-list-head { padding-top: 12px; }
  .shp-layout[data-preview-open] { grid-template-rows: minmax(0, 1fr); }
  .shp-layout[data-preview-open] .shp-groups { display: none; }
}
`;

/** 安装一次样式表，返回卸载函数。 */
export function installStyle(doc: Document): () => void {
  doc.getElementById(STYLE_ID)?.remove();
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.append(style);
  return () => { style.remove(); };
}
