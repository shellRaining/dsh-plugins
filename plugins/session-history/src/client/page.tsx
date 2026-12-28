// “历史会话”主面板：左栏分组，中栏会话列表，右栏会话记录。
import { memo, useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type {
  Observable, RenderSlot, SelectorHook, SessionListState, SessionProviderComponent, SessionReference,
  Translate, UseResource, WorkspaceSnapshot,
} from './host.ts';
import {
  ArchiveIcon, BackIcon, CloseIcon, FolderDashedIcon, FolderIcon, LayersIcon, OpenIcon, PinIcon, SearchIcon,
} from './icons.tsx';
import {
  ALL_GROUP, buildCatalog, filterRows, matchesAll, statusCounts, terms, workspaceTitle,
  type Catalog, type Group, type GroupKey, type Row, type StatusFilter,
} from './model.ts';
import type { ActionResult } from './preview.tsx';
import type { BrowserState, Notice } from './state.ts';

export const PREVIEW_SLOT = 'sessionHistory.preview.conversation';
const PAGE_SIZE = 150;
const CONTENT_SEARCH_DELAY = 300;
/** 索引还在建立时隔多久重查一次，逐次翻倍到上限，与宿主侧栏的搜索一致。 */
const INDEXING_RETRY_DELAY = 2_000;
const INDEXING_RETRY_LIMIT = 30_000;
const STATUSES: readonly StatusFilter[] = ['all', 'active', 'archived'];

export interface PreviewValue {
  readonly reference: SessionReference;
}

export interface ContentHits {
  /** 会话 id 到对话片段；只命中标题时片段为空。 */
  readonly hits: ReadonlyMap<string, string>;
  /** 宿主还在建索引，结果不完整。 */
  readonly indexing: boolean;
}

export interface PageInjected {
  readonly hooks: {
    readonly browser: Observable<BrowserState>;
    readonly localeId: Observable<string>;
    readonly contentIndex: Observable<boolean>;
    /** 快捷键打开本页后为 true，搜索框获得焦点后由页面清除。 */
    readonly searchFocus: Observable<boolean>;
  };
  readonly update: (patch: Partial<BrowserState>) => void;
  readonly searchFocused: () => void;
  readonly openSession: (sessionId: string) => void;
  readonly archive: (sessionId: string, stopActivity: boolean) => Promise<ActionResult>;
  /** `refresh` 表示索引建立期间重查同一个词。 */
  readonly searchContent: (query: string, signal: AbortSignal, refresh: boolean) => Promise<ContentHits>;
  readonly previewAddress: (sessionId: string) => string;
}

export interface PageProps extends Omit<PageInjected, 'hooks'> {
  readonly t: Translate;
  readonly useSessions: SelectorHook<SessionListState>;
  readonly useWorkspaces: SelectorHook<WorkspaceSnapshot>;
  readonly useResource: UseResource;
  readonly useBrowser: SelectorHook<BrowserState>;
  readonly useLocaleId: SelectorHook<string>;
  readonly useContentIndex: SelectorHook<boolean>;
  readonly useSearchFocus: SelectorHook<boolean>;
  readonly renderSlot: RenderSlot;
  readonly SessionProvider: SessionProviderComponent;
}

// ---- 时间格式

const formatters = new Map<string, { relative: Intl.RelativeTimeFormat; date: Intl.DateTimeFormat; year: Intl.DateTimeFormat; full: Intl.DateTimeFormat }>();

function formattersFor(locale: string) {
  let entry = formatters.get(locale);
  if (entry === undefined) {
    entry = {
      relative: new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
      date: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
      year: new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }),
      full: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    };
    formatters.set(locale, entry);
  }
  return entry;
}

function relativeTime(time: number, now: number, locale: string): string {
  const format = formattersFor(locale);
  const delta = time - now;
  const abs = Math.abs(delta);
  if (abs < 60_000) return format.relative.format(0, 'second');
  if (abs < 3_600_000) return format.relative.format(Math.round(delta / 60_000), 'minute');
  if (abs < 86_400_000) return format.relative.format(Math.round(delta / 3_600_000), 'hour');
  if (abs < 7 * 86_400_000) return format.relative.format(Math.round(delta / 86_400_000), 'day');
  return new Date(time).getFullYear() === new Date(now).getFullYear()
    ? format.date.format(time)
    : format.year.format(time);
}

function fullTime(time: number, locale: string): string {
  return formattersFor(locale).full.format(time);
}

// ---- 小组件

function sessionTitle(title: string | undefined, t: Translate): string {
  return title === undefined || title.trim() === '' ? t('untitled') : title;
}

function groupLabel(group: Group, t: Translate): string {
  switch (group.kind) {
    case 'all': return t('groups.all');
    case 'none': return t('groups.none');
    case 'workspace': return workspaceTitle(group.title, t('groups.defaultWorkspace'));
    case 'directory': return group.title;
  }
}

function SearchField({ value, placeholder, clearLabel, onChange, compact, inputRef, onArrowDown }: {
  readonly value: string;
  readonly placeholder: string;
  readonly clearLabel: string;
  readonly onChange: (value: string) => void;
  readonly compact?: boolean;
  readonly inputRef?: RefObject<HTMLInputElement | null>;
  /** ↓ 离开搜索框进入列表。 */
  readonly onArrowDown?: () => void;
}) {
  return (
    <label className={compact === true ? 'shp-search shp-search-compact' : 'shp-search'}>
      <SearchIcon size={14} />
      <input
        ref={inputRef}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        onChange={event => { onChange(event.currentTarget.value); }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value !== '') { event.stopPropagation(); onChange(''); }
          if (event.key === 'ArrowDown' && onArrowDown !== undefined && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onArrowDown();
          }
        }}
      />
      {value === '' ? null : (
        <button type="button" className="shp-icon-button" aria-label={clearLabel} title={clearLabel} onClick={() => { onChange(''); }}>
          <CloseIcon size={14} />
        </button>
      )}
    </label>
  );
}

/** 显示用路径：家目录写成 ~，完整路径放在悬停提示里。 */
function displayPath(path: string): string {
  return path.replace(/^(?:\/Users|\/home)\/[^/]+(?=\/|$)/u, '~');
}

/** 路径太长时省略开头，留下最能区分的末几级目录。 */
function PathText({ path, className }: { readonly path: string; readonly className: string }) {
  return <span className={`${className} shp-path`} title={path}><bdi dir="ltr">{displayPath(path)}</bdi></span>;
}

function GroupButton({ group, label, selected, showPath, t, onSelect }: {
  readonly group: Group;
  readonly label: string;
  readonly selected: boolean;
  /** 同名分组才显示路径；其余分组的路径只在悬停提示和中栏标题下出现。 */
  readonly showPath: boolean;
  readonly t: Translate;
  readonly onSelect: (key: GroupKey) => void;
}) {
  const Icon = group.kind === 'all' ? LayersIcon : group.kind === 'workspace' ? FolderIcon : FolderDashedIcon;
  const count = group.sessionIds.length;
  const description = group.archived > 0
    ? t('groups.countWithArchived', { count, archived: group.archived })
    : t('groups.count', { count });
  const tooltip = [label, group.path, group.kind === 'directory' ? t('groups.notInSidebar') : undefined]
    .filter(part => part !== undefined && part !== '').join('\n');
  return (
    <button
      type="button"
      className="shp-group"
      aria-current={selected ? 'true' : undefined}
      aria-description={description}
      title={tooltip}
      onClick={() => { onSelect(group.key); }}
    >
      <Icon size={16} className="shp-group-icon" />
      <span className="shp-group-text">
        <span className="shp-group-title">{label}</span>
        {showPath && group.path !== undefined ? <PathText path={group.path} className="shp-group-path" /> : null}
      </span>
      <span className="shp-group-count" aria-hidden="true">{count}</span>
    </button>
  );
}

interface RowViewProps {
  readonly row: Row;
  readonly index: number;
  readonly selected: boolean;
  readonly showGroup: boolean;
  readonly groupName: string;
  readonly time: string;
  readonly fullTime: string;
  readonly t: Translate;
  readonly onSelect: (id: string) => void;
}

/**
 * 行首固定宽度的状态位，一行只放一个标记：运行中 > 已归档 > 已置顶。
 * 状态不占额外的行，所有会话行同高；已归档同时把标题调暗，不只靠图标或颜色之一区分。
 */
function RowState({ row, t }: { readonly row: Row; readonly t: Translate }) {
  let state: 'running' | 'archived' | 'pinned' | undefined;
  if (row.summary.running) state = 'running';
  else if (row.archived) state = 'archived';
  else if (row.pinned) state = 'pinned';
  const label = state === undefined ? undefined : t(`badge.${state}`);
  return (
    <span className="shp-row-state" data-state={state} role={label === undefined ? undefined : 'img'} aria-label={label} title={label}>
      {state === 'running' ? <span className="shp-dot" /> : null}
      {state === 'archived' ? <ArchiveIcon size={14} /> : null}
      {state === 'pinned' ? <PinIcon size={14} /> : null}
    </span>
  );
}

const RowView = memo(function RowView({ row, index, selected, showGroup, groupName, time, fullTime: absolute, t, onSelect }: RowViewProps) {
  const { summary } = row;
  return (
    <li className="shp-row" data-archived={row.archived ? '' : undefined}>
      <button
        type="button"
        className="shp-row-button"
        aria-current={selected ? 'true' : undefined}
        data-row-index={index}
        onClick={() => { onSelect(row.id); }}
      >
        <span className="shp-row-head">
          <RowState row={row} t={t} />
          <span className="shp-row-title">{sessionTitle(summary.title, t)}</span>
          <time className="shp-row-time" dateTime={new Date(summary.updatedAt).toISOString()} title={absolute}>{time}</time>
        </span>
        {showGroup ? <span className="shp-row-group">{groupName}</span> : null}
        {row.snippet === undefined || row.snippet === '' ? null : (
          <span className="shp-row-snippet" title={t('list.contentMatch')}>{row.snippet}</span>
        )}
      </button>
    </li>
  );
});

// ---- 内容检索

interface ContentSearch extends ContentHits {
  readonly query: string;
  readonly pending: boolean;
}

const NO_CONTENT: ContentSearch = { query: '', hits: new Map(), indexing: false, pending: false };

function useContentSearch(query: string, enabled: boolean, search: PageProps['searchContent']): ContentSearch {
  const [state, setState] = useState<ContentSearch>(NO_CONTENT);
  const trimmed = enabled ? query.trim() : '';
  useEffect(() => {
    if (trimmed.length < 2) {
      setState(NO_CONTENT);
      return undefined;
    }
    const controller = new AbortController();
    setState(previous => ({ ...(previous.query === trimmed ? previous : NO_CONTENT), query: trimmed, pending: true }));
    let timer: ReturnType<typeof setTimeout>;
    const run = (delay: number, refresh: boolean, retry: number): void => {
      timer = setTimeout(() => {
        search(trimmed, controller.signal, refresh).then(
          (found) => {
            if (controller.signal.aborted) return;
            setState({ query: trimmed, ...found, pending: false });
            if (found.indexing) run(retry, true, Math.min(retry * 2, INDEXING_RETRY_LIMIT));
          },
          () => {
            if (controller.signal.aborted) return;
            // 检索失败时保留已有结果和标题匹配，不额外报错，与侧栏搜索一致。
            setState(previous => ({ ...previous, indexing: false, pending: false }));
          },
        );
      }, delay);
    };
    run(CONTENT_SEARCH_DELAY, false, INDEXING_RETRY_DELAY);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, search]);
  return state.query === trimmed ? state : NO_CONTENT;
}

// ---- 页面

export function SessionHistoryPage(props: PageProps) {
  const { t, useSessions, useWorkspaces, useBrowser, useLocaleId, useContentIndex, useSearchFocus, update, searchFocused } = props;
  const sessions = useSessions(state => state);
  const workspaces = useWorkspaces(state => state);
  const browser = useBrowser(state => state);
  const locale = useLocaleId(id => id);
  const catalog = useMemo(() => buildCatalog(sessions, workspaces), [sessions, workspaces]);
  const contentIndex = useContentIndex(available => available);
  const content = useContentSearch(browser.query, contentIndex, props.searchContent);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // 预览里未归档会话的输入框挂载后会自动取得焦点（宿主行为），而会话记录是异步加载的，
  // 抢焦点的时间不固定。用快捷键打开本页或用方向键浏览列表时记下焦点该留在哪里，
  // 焦点被抢进预览就放回去；用户点击或按 Tab 主动离开后不再干预。
  const focusHold = useRef<'search' | 'row' | undefined>(undefined);
  const focusPending = useSearchFocus(pending => pending);
  useEffect(() => {
    if (!focusPending) return;
    searchFocused();
    focusHold.current = 'search';
    searchRef.current?.focus();
    searchRef.current?.select();
  }, [focusPending, searchFocused]);
  const keepFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const hold = focusHold.current;
    if (hold === undefined || !(event.target instanceof Element) || event.target.closest('.shp-preview') === null) return;
    const target = hold === 'search'
      ? searchRef.current
      : rootRef.current?.querySelector<HTMLElement>('.shp-row-button[aria-current="true"]');
    target?.focus({ preventScroll: true });
  };
  const releaseFocus = (): void => { focusHold.current = undefined; };

  const current = catalog.byKey.get(browser.group) ?? catalog.all;
  const labelOf = useMemo(() => {
    const cache = new Map<GroupKey, string>();
    return (key: GroupKey): string => {
      let label = cache.get(key);
      if (label === undefined) {
        const entry = catalog.byKey.get(key);
        label = entry === undefined ? t('groups.none') : groupLabel(entry, t);
        cache.set(key, label);
      }
      return label;
    };
  }, [catalog, t, locale]);
  const rows = useMemo(
    () => filterRows(catalog, sessions, current.key, browser.status, browser.query, labelOf, t('untitled'), content.hits),
    [catalog, sessions, current.key, browser.status, browser.query, labelOf, t, content.hits],
  );
  const loading = sessions.phase !== 'ready' && sessions.ids.length === 0;
  const selected = browser.selected;
  const selectedSummary = selected === undefined ? undefined : sessions.byId[selected];
  const enterList = (): void => {
    const first = rows[0];
    if (first === undefined) return;
    focusHold.current = 'row';
    update({ selected: first.id, notice: undefined });
    rootRef.current?.querySelector<HTMLElement>('.shp-row-list [data-row-index="0"]')?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="shp-root"
      data-session-history=""
      onFocus={keepFocus}
      onPointerDownCapture={releaseFocus}
      onKeyDownCapture={(event) => { if (event.key === 'Tab') releaseFocus(); }}
    >
      <div className="shp-layout" data-preview-open={selectedSummary === undefined ? undefined : ''}>
        <GroupPane catalog={catalog} current={current.key} query={browser.groupQuery} t={t} update={update} />
        <section className="shp-list" aria-label={t('list.label')}>
          <header className="shp-list-head" data-window-drag="">
            <div className="shp-list-titles">
              <h2 className="shp-list-title">{labelOf(current.key)}</h2>
              {current.path === undefined ? null : <PathText path={current.path} className="shp-list-path" />}
            </div>
            <StatusTabs group={current} status={browser.status} t={t} update={update} />
            <SearchField
              value={browser.query}
              placeholder={t(contentIndex ? 'list.search' : 'list.searchTitles')}
              clearLabel={t('list.clear')}
              onChange={(query) => { update({ query }); }}
              inputRef={searchRef}
              onArrowDown={enterList}
            />
            {content.pending || content.indexing
              ? <p className="shp-hint" role="status">{t(content.pending ? 'list.searchingContent' : 'list.indexingContent')}</p>
              : null}
          </header>
          <SessionRows
            key={`${current.key}\n${browser.status}\n${browser.query}`}
            rows={rows}
            loading={loading}
            selected={selected}
            showGroup={current.key === ALL_GROUP}
            labelOf={labelOf}
            locale={locale}
            status={browser.status}
            query={browser.query}
            t={t}
            onSelect={(id) => { focusHold.current = 'row'; update({ selected: id, notice: undefined }); }}
            onLeaveTop={() => { focusHold.current = 'search'; searchRef.current?.focus(); }}
          />
        </section>
        <section className="shp-preview" aria-label={t('preview.label')}>
          {selected === undefined || selectedSummary === undefined
            ? (
              <div className="shp-preview-empty">
                <ArchiveIcon size={28} />
                <span>{t('preview.empty')}</span>
              </div>
            )
            : (
              <PreviewPane
                key={selected}
                {...props}
                sessionId={selected}
                catalog={catalog}
                sessions={sessions}
                locale={locale}
                notice={browser.notice}
              />
            )}
        </section>
      </div>
    </div>
  );
}

function GroupPane({ catalog, current, query, t, update }: {
  readonly catalog: Catalog;
  readonly current: GroupKey;
  readonly query: string;
  readonly t: Translate;
  readonly update: PageProps['update'];
}) {
  const needles = terms(query);
  const keep = (group: Group): boolean =>
    needles.length === 0 || matchesAll(`${groupLabel(group, t)}\n${group.path ?? ''}`, needles);
  const registered = catalog.workspaces.filter(keep);
  const others = catalog.others.filter(keep);
  const select = (key: GroupKey): void => { update({ group: key }); };
  // 名称相同的分组（比如两个都叫 review 的目录）只靠名字分不开，这几行另外显示路径。
  const seen = new Map<string, number>();
  for (const group of [...catalog.workspaces, ...catalog.others]) {
    const label = groupLabel(group, t);
    seen.set(label, (seen.get(label) ?? 0) + 1);
  }
  const button = (group: Group) => {
    const label = groupLabel(group, t);
    return (
      <GroupButton
        key={group.key}
        group={group}
        label={label}
        selected={current === group.key}
        showPath={(seen.get(label) ?? 0) > 1}
        t={t}
        onSelect={select}
      />
    );
  };
  return (
    <aside className="shp-groups" aria-label={t('groups.label')}>
      <header className="shp-groups-head" data-window-drag="">
        <h1 className="shp-title">{t('page.title')}</h1>
        <SearchField
          compact
          value={query}
          placeholder={t('groups.filter')}
          clearLabel={t('list.clear')}
          onChange={(groupQuery) => { update({ groupQuery }); }}
        />
      </header>
      <nav className="shp-group-list">
        <GroupButton group={catalog.all} label={t('groups.all')} selected={current === ALL_GROUP} showPath={false} t={t} onSelect={select} />
        {registered.length === 0 ? null : <h3 className="shp-group-section">{t('groups.registered')}</h3>}
        {registered.map(button)}
        {others.length === 0 ? null : (
          <h3 className="shp-group-section" title={t('groups.othersHint')}>{t('groups.others')}</h3>
        )}
        {others.map(button)}
        {registered.length === 0 && others.length === 0 && needles.length > 0
          ? <p className="shp-hint">{t('groups.noMatch')}</p>
          : null}
      </nav>
    </aside>
  );
}

function StatusTabs({ group, status, t, update }: {
  readonly group: Group;
  readonly status: StatusFilter;
  readonly t: Translate;
  readonly update: PageProps['update'];
}) {
  const counts = statusCounts(group);
  return (
    <div className="shp-tabs" role="radiogroup" aria-label={t('status.label')}>
      {STATUSES.map(value => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={status === value}
          className="shp-tab"
          onClick={() => { update({ status: value }); }}
        >
          {t(`status.${value}`)}
          <span className="shp-tab-count">{counts[value]}</span>
        </button>
      ))}
    </div>
  );
}

function SessionRows({ rows, loading, selected, showGroup, labelOf, locale, status, query, t, onSelect, onLeaveTop }: {
  readonly rows: readonly Row[];
  readonly loading: boolean;
  readonly selected: string | undefined;
  readonly showGroup: boolean;
  readonly labelOf: (key: GroupKey) => string;
  readonly locale: string;
  readonly status: StatusFilter;
  readonly query: string;
  readonly t: Translate;
  readonly onSelect: (id: string) => void;
  /** 在第一行按 ↑ 回到搜索框。 */
  readonly onLeaveTop: () => void;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLOListElement>(null);
  const now = Date.now();
  const visible = rows.slice(0, limit);

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-row-index]') : null;
    const from = target === null ? -1 : Number(target.dataset['rowIndex']);
    if (event.key === 'ArrowUp' && from === 0) {
      event.preventDefault();
      onLeaveTop();
      return;
    }
    const next = Math.min(visible.length - 1, Math.max(0, from + (event.key === 'ArrowDown' ? 1 : -1)));
    const row = visible[next];
    if (row === undefined) return;
    event.preventDefault();
    onSelect(row.id);
    listRef.current?.querySelector<HTMLElement>(`[data-row-index="${next}"]`)?.focus();
  };

  let empty: ReactNode = null;
  if (loading) empty = t('list.loading');
  else if (rows.length === 0) {
    empty = query.trim() !== ''
      ? t('list.noMatch', { query: query.trim() })
      : status === 'archived' ? t('list.emptyArchived') : status === 'active' ? t('list.emptyActive') : t('list.empty');
  }

  return (
    <div className="shp-rows">
      {empty === null ? null : <p className="shp-empty">{empty}</p>}
      <ol ref={listRef} className="shp-row-list" onKeyDown={onKeyDown}>
        {visible.map((row, index) => (
          <RowView
            key={row.id}
            row={row}
            index={index}
            selected={row.id === selected}
            showGroup={showGroup}
            groupName={labelOf(row.groupKey)}
            time={relativeTime(row.summary.updatedAt, now, locale)}
            fullTime={fullTime(row.summary.updatedAt, locale)}
            t={t}
            onSelect={onSelect}
          />
        ))}
      </ol>
      {rows.length > limit ? (
        <button type="button" className="shp-more" onClick={() => { setLimit(value => value + PAGE_SIZE); }}>
          {t('list.more', { count: rows.length - limit })}
        </button>
      ) : null}
    </div>
  );
}

function PreviewPane(props: PageProps & {
  readonly sessionId: string;
  readonly catalog: Catalog;
  readonly sessions: SessionListState;
  readonly locale: string;
  readonly notice: Notice | undefined;
}) {
  const { sessionId, catalog, sessions, locale, t, useResource, SessionProvider, renderSlot, update } = props;
  const summary = sessions.byId[sessionId];
  const archived = catalog.archived.has(sessionId);
  const resource = useResource<PreviewValue>(props.previewAddress(sessionId));
  const [busy, setBusy] = useState(false);
  const notice = props.notice?.sessionId === sessionId ? props.notice : undefined;

  // 成功不提示：归档后输入框位置换成只读说明、顶部按钮消失，结果本身就看得见。只报需要处理的情况。
  const archive = (stopActivity: boolean): void => {
    setBusy(true);
    update({ notice: undefined });
    void props.archive(sessionId, stopActivity).then((result) => {
      setBusy(false);
      if (!result.ok) update({ notice: result.reason === 'active' ? { sessionId, kind: 'active' } : { sessionId, kind: 'failed', message: result.message } });
    });
  };

  if (summary === undefined) return null;
  const title = sessionTitle(summary.title, t);
  let noticeText: string | undefined;
  if (notice?.kind === 'active') noticeText = t('notice.archiveActive');
  else if (notice?.kind === 'failed') noticeText = t('notice.failed', { message: notice.message });

  // 已归档会话的唯一操作“取消归档”在底部输入框位置，顶部不重复放。
  return (
    <div className="shp-preview-inner">
      <header className="shp-preview-head" data-window-drag="">
        <button
          type="button"
          className="shp-icon-button shp-back"
          aria-label={t('action.back')}
          title={t('action.back')}
          onClick={() => { update({ selected: undefined, notice: undefined }); }}
        >
          <BackIcon size={16} />
        </button>
        <h2 className="shp-preview-title" title={`${title}\n${t('preview.updated', { time: fullTime(summary.updatedAt, locale) })}`}>
          {title}
        </h2>
        {archived ? null : (
          <div className="shp-preview-actions">
            <button type="button" className="shp-button shp-outline" disabled={busy} onClick={() => { archive(false); }}>
              <ArchiveIcon size={14} />
              {t('action.archive')}
            </button>
            <button type="button" className="shp-button shp-primary" disabled={busy} onClick={() => { props.openSession(sessionId); }}>
              <OpenIcon size={14} />
              {t('action.open')}
            </button>
          </div>
        )}
      </header>
      {noticeText === undefined ? null : (
        <div className="shp-notice" role="status">
          <span>{noticeText}</span>
          {notice?.kind === 'active' ? (
            <button type="button" className="shp-button shp-outline shp-small" disabled={busy} onClick={() => { archive(true); }}>
              {t('action.stopArchive')}
            </button>
          ) : null}
          <button type="button" className="shp-icon-button" aria-label={t('action.dismiss')} title={t('action.dismiss')} onClick={() => { update({ notice: undefined }); }}>
            <CloseIcon size={14} />
          </button>
        </div>
      )}
      <div className="shp-preview-body">
        {resource.value !== undefined
          ? (
            // 归档状态变化时重新挂载，让输入框接管按新状态重新选择。
            <SessionProvider key={archived ? 'archived' : 'active'} session={resource.value.reference}>
              {renderSlot(PREVIEW_SLOT, {})}
            </SessionProvider>
          )
          : (
            <p className="shp-empty">
              {resource.failure === undefined ? t('preview.loading') : t('preview.failed', { message: resource.failure.message })}
            </p>
          )}
      </div>
    </div>
  );
}
