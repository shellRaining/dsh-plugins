// The search palette. Pure presentation over injected callbacks: it holds the
// query, the current results and the selection, and asks the Host for results
// and previews; opening a Session is the injected `open` callback's job.
//
// Layout follows Win10's content-over-chrome rules: one left edge, three type
// sizes, no boxes or key hints. Material, corners, Reveal and motion come from
// the active theme (dsh-fluent-theme when installed), not from this file.
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Coverage, PreviewResult, QuerySummary, SearchResult, SessionHit, Snippet, TextRange } from '../shared/protocol.ts';
import type { FinderApi } from './api.ts';
import { FinderError } from './api.ts';
import type { SelectorHook, Translate, WorkspaceSnapshot } from './host.ts';
import type { FinderState } from './store.ts';
import { paletteCss } from './styles.ts';

const SEARCH_DEBOUNCE_MS = 120;
const PREVIEW_DEBOUNCE_MS = 90;
/** First and longest pause before asking again while the index catches up; each repeat doubles it. */
const RETRY_MS = 1000;
const RETRY_MAX_MS = 8000;
const DAY_MS = 86_400_000;
const NO_ARCHIVED: readonly string[] = [];
const NO_HITS: readonly SessionHit[] = [];

export interface PaletteProps {
  readonly t: Translate;
  readonly useFinder: SelectorHook<FinderState>;
  readonly useWorkspaces: SelectorHook<WorkspaceSnapshot>;
  readonly api: FinderApi;
  readonly close: () => void;
  readonly open: (hit: SessionHit, snippet: Snippet | null, archived: boolean) => void;
  readonly openSettings: (() => void) | undefined;
  readonly language: () => string;
}

function Marked({ text, ranges }: { readonly text: string; readonly ranges: readonly TextRange[] }): ReactNode {
  if (ranges.length === 0) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach((range, index) => {
    if (range.start > at) parts.push(text.slice(at, range.start));
    parts.push(<mark key={index} className="sf-mark">{text.slice(range.start, range.end)}</mark>);
    at = range.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

function relativeTime(time: number, language: string): string {
  const diff = time - Date.now();
  const minutes = Math.round(diff / 60_000);
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 7) return format.format(days, 'day');
  return new Intl.DateTimeFormat(language, sameYear(time)
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' }).format(time);
}

function sameYear(time: number): boolean {
  return new Date(time).getFullYear() === new Date().getFullYear();
}

type DayGroup = 'today' | 'yesterday' | 'week' | 'earlier';

function startOfToday(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function dayGroup(time: number, todayStart: number): DayGroup {
  if (time >= todayStart) return 'today';
  if (time >= todayStart - DAY_MS) return 'yesterday';
  if (time >= todayStart - 6 * DAY_MS) return 'week';
  return 'earlier';
}

/** A row's time under a day header: relative today, then the clock, the weekday, and finally the date. */
function groupedTime(time: number, group: DayGroup, language: string): string {
  if (group === 'today') return relativeTime(time, language);
  const options: Intl.DateTimeFormatOptions = group === 'yesterday'
    ? { hour: '2-digit', minute: '2-digit' }
    : group === 'week'
      ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
      : sameYear(time) ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(language, options).format(time);
}

function startedAt(time: number, language: string): string {
  const options: Intl.DateTimeFormatOptions = sameYear(time)
    ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  return new Intl.DateTimeFormat(language, options).format(time);
}

/** The days a time filter covers; its `to` is exclusive. */
function rangeText(from: number, to: number, language: string): string {
  const last = Math.max(from, to - 1);
  const options: Intl.DateTimeFormatOptions = sameYear(from) && sameYear(last)
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(language, options).formatRange(from, last);
}

function SearchIcon(): ReactNode {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="9.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.9 10.1 1.5 14.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function GearIcon(): ReactNode {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** What the index is still missing, for the header; null when it answered from everything it knows of. */
function indexNote(t: Translate, coverage: Coverage | undefined): { readonly text: string; readonly busy: boolean } | null {
  const progress = coverage?.progress ?? null;
  if (coverage === undefined || progress === null) return null;
  return coverage.updating
    ? { text: t('status.indexing', { done: progress.indexed, total: progress.total }), busy: true }
    : { text: t('status.missing', { count: progress.total - progress.indexed }), busy: false };
}

/** How the Host read the query's filters: the time range, workspaces and exclusions. */
function filterNote(t: Translate, summary: QuerySummary | undefined, language: string): ReactNode[] {
  if (summary === undefined) return [];
  const parts: ReactNode[] = [];
  if (summary.time !== null) {
    parts.push(<Fragment key="time"><b>{summary.time.label}</b> {rangeText(summary.time.from, summary.time.to, language)}</Fragment>);
  }
  for (const name of summary.workspaces) parts.push(<Fragment key={`ws:${name}`}>{t('filter.workspace', { name })}</Fragment>);
  for (const word of summary.excluded) parts.push(<Fragment key={`ex:${word}`}>{t('filter.excluded', { word })}</Fragment>);
  return parts.flatMap((part, index) => index === 0 ? [part] : [<Fragment key={`sep:${index}`}> · </Fragment>, part]);
}

interface BodyProps extends Omit<PaletteProps, 'useFinder'> {
  readonly archived: ReadonlySet<string>;
}

interface LoadedResult extends SearchResult {
  /** The text it answers. */
  readonly text: string;
}

interface LoadedPreview extends PreviewResult {
  /** `previewKey` it was read for. */
  readonly key: string;
}

const previewKey = (hit: SessionHit, query: string): string => `${hit.sessionId}\n${query}`;

const NO_PREVIEW: PreviewResult = { snippets: [], outline: [] };

/** The hit's own match first, then the others in its Session once they are loaded. */
function snippetsOf(hit: SessionHit | undefined, loaded: PreviewResult): readonly Snippet[] {
  const best = hit?.snippet ?? null;
  if (best === null) return loaded.snippets;
  return [best, ...loaded.snippets.filter(({ seq, source }) => seq !== best.seq || source !== best.source)];
}

function PaletteBody(props: BodyProps): ReactNode {
  const { t, api } = props;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<LoadedResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [snippetIndex, setSnippetIndex] = useState(0);
  const [preview, setPreview] = useState<LoadedPreview | null>(null);
  /** How often the same text was asked again while the index caught up. */
  const [retry, setRetry] = useState({ text: '', count: 0 });
  const composing = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const language = props.language();

  const retries = retry.text === query ? retry.count : 0;
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.search(query, retries > 0, controller.signal).then((value) => {
        setResult({ ...value, text: query });
        setError(null);
      }, (reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof FinderError && reason.code === 'unavailable'
          ? t('error.unavailable')
          : t('error.generic', { message: reason instanceof Error ? reason.message : String(reason) }));
      });
    }, query === '' || retries > 0 ? 0 : SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, query, retries, t]);

  // New results reset the selection; a repeat while indexing keeps the place.
  useEffect(() => { setSelected(0); setSnippetIndex(0); }, [query]);

  useEffect(() => {
    if (result === null || !result.coverage.updating || result.text !== query) return undefined;
    const timer = setTimeout(() => { setRetry({ text: query, count: retries + 1 }); }, Math.min(RETRY_MS * 2 ** retries, RETRY_MAX_MS));
    return () => { clearTimeout(timer); };
  }, [result, query, retries]);

  const hits = result?.hits ?? NO_HITS;
  const current = hits[Math.min(selected, Math.max(hits.length - 1, 0))];
  const loaded = current !== undefined && preview?.key === previewKey(current, query) ? preview : NO_PREVIEW;
  const snippets = useMemo(() => snippetsOf(current, loaded), [current, loaded]);
  const focused = Math.min(snippetIndex, Math.max(snippets.length - 1, 0));
  const snippet = snippets[focused] ?? null;

  const key = current === undefined ? undefined : previewKey(current, query);
  const listedId = current?.sessionId;
  /** Session whose log holds the hit's match: itself, or one of its subagents. */
  const searchedId = current?.snippet?.sessionId ?? listedId;
  useEffect(() => {
    if (key === undefined || searchedId === undefined) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.preview(searchedId, searchedId !== listedId, query, controller.signal)
        .then((value) => { setPreview({ ...value, key }); }, () => {
          if (!controller.signal.aborted) setPreview({ ...NO_PREVIEW, key });
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, key, listedId, searchedId, query]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, hits]);

  // Bring the match into view inside the preview pane only; scrollIntoView would also move the dialog.
  useEffect(() => {
    const pane = previewRef.current;
    if (pane === null) return;
    const target = pane.querySelector('[data-focus]');
    if (target === null || focused === 0) {
      pane.scrollTop = 0;
      return;
    }
    const box = pane.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom) pane.scrollTop += rect.top - box.top - 8;
  }, [snippets, focused]);

  const openCurrent = (hit: SessionHit | undefined, chosen: Snippet | null): void => {
    if (hit === undefined) return;
    props.open(hit, chosen, props.archived.has(hit.sessionId));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (composing.current || event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelected(index => Math.min(Math.max(index + step, 0), Math.max(hits.length - 1, 0)));
      setSnippetIndex(0);
    } else if (event.key === 'Tab' && snippets.length > 1) {
      event.preventDefault();
      const count = snippets.length;
      setSnippetIndex((focused + (event.shiftKey ? count - 1 : 1)) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openCurrent(current, snippet);
    }
  };

  const summary = result?.query;
  /** Query words present: rank by relevance under "best match"; otherwise group by day like a recent list. */
  const ranked = (summary?.terms.length ?? 0) > 0;
  const filters = filterNote(t, summary, language);
  const status = indexNote(t, result?.coverage);
  const todayStart = startOfToday();

  const othersLabel = (): string => {
    const { total = 0, more = false } = result ?? {};
    const others = Math.max(total - 1, 0);
    const count = more ? `${others}+` : String(others);
    return more || total > hits.length
      ? t('group.othersLimited', { count, shown: hits.length - 1 })
      : t('group.others', { count });
  };

  const rows: ReactNode[] = [];
  let lastGroup: string | undefined;
  hits.forEach((hit, index) => {
    const group = ranked ? (index === 0 ? 'best' : 'others') : dayGroup(hit.lastActivity, todayStart);
    if (group !== lastGroup) {
      rows.push(
        <div key={`group:${group}:${index}`} className="sf-group" role="presentation">
          {group === 'others' ? othersLabel() : t(`group.${group}`)}
        </div>,
      );
      lastGroup = group;
    }
    const isCurrent = index === selected;
    const archived = props.archived.has(hit.sessionId);
    const shown = isCurrent ? snippet : hit.snippet;
    const when = group === 'best' || group === 'others'
      ? relativeTime(hit.lastActivity, language)
      : groupedTime(hit.lastActivity, group, language);
    rows.push(
      <button
        type="button"
        key={hit.sessionId}
        role="option"
        className="sf-hit"
        aria-selected={isCurrent}
        data-best={group === 'best' || undefined}
        data-archived={archived || undefined}
        tabIndex={-1}
        onMouseDown={(event) => { event.preventDefault(); }}
        onClick={() => { openCurrent(hit, shown); }}
        onMouseEnter={() => { if (!isCurrent) { setSelected(index); setSnippetIndex(0); } }}
      >
        <span className="sf-line">
          <span className="sf-title"><Marked text={hit.title || t('untitled')} ranges={hit.title ? hit.titleHighlights : []} /></span>
          <span className="sf-when">{archived ? `${t('archived')} · ${when}` : when}</span>
        </span>
        <span className="sf-sub">{shown === null ? hit.workspace : <Marked text={shown.text} ranges={shown.highlights} />}</span>
      </button>,
    );
  });

  const currentArchived = current !== undefined && props.archived.has(current.sessionId);
  const section = snippets.length > 1
    ? t('preview.position', { at: focused + 1, total: snippets.length })
    : snippets.length === 1 ? t('preview.match') : loaded.outline.length > 0 ? t('preview.outline') : null;

  return (
    <>
      <div className="sf-head">
        <SearchIcon />
        <input
          className="sf-input"
          data-modal-autofocus=""
          value={query}
          placeholder={t('placeholder')}
          aria-label={t('dialog')}
          spellCheck={false}
          onChange={(event) => { setQuery(event.target.value); }}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onKeyDown={onKeyDown}
        />
        {filters.length > 0 && <span className="sf-note">{filters}</span>}
        {status !== null && <span className="sf-note">{status.text}</span>}
        {props.openSettings !== undefined && (
          <Button variant="ghost" size="sm" icon={<GearIcon />} aria-label={t('settings')} title={t('settings')} onClick={props.openSettings} />
        )}
        {status?.busy === true && <div className="sf-progress" aria-hidden="true"><span /><span /><span /><span /><span /></div>}
      </div>
      <div className="sf-body">
        <div className="sf-list" ref={listRef} role="listbox" aria-label={t('dialog')}>
          {error !== null && <div className="sf-empty" data-error="">{error}</div>}
          {error === null && result !== null && hits.length === 0 && (
            <div className="sf-empty">{t('noResults')}<p>{t('tips')}</p></div>
          )}
          {error === null && rows}
        </div>
        <div className="sf-preview" aria-live="polite">
          {current !== undefined && (
            <div className="sf-p-head">
              <div className="sf-p-title"><Marked text={current.title || t('untitled')} ranges={current.title ? current.titleHighlights : []} /></div>
              <div className="sf-p-meta">
                {[
                  current.workspace,
                  t('meta.started', { date: startedAt(current.createdAt, language) }),
                  t('meta.updated', { time: relativeTime(current.lastActivity, language) }),
                  currentArchived ? t('archived') : null,
                ].filter(part => part !== null && part !== '').join(' · ')}
              </div>
              <div className="sf-p-actions">
                <Button variant="primary" size="sm" onClick={() => { openCurrent(current, snippet); }}>
                  {currentArchived ? t('unarchiveOpen') : t('open')}
                </Button>
              </div>
              {section !== null && <div className="sf-p-section">{section}</div>}
            </div>
          )}
          <div className="sf-p-scroll" ref={previewRef}>
            {snippets.map((item, index) => (
              <div key={`${index}:${item.seq}`} className="sf-item" data-focus={index === focused || undefined}>
                <div className="sf-item-head">
                  {t(`source.${item.source}`)} · {relativeTime(item.time, language)}
                  {item.source !== 'user' && item.turnPrompt !== '' && ` · ${t('preview.asked', { prompt: item.turnPrompt })}`}
                </div>
                <div className="sf-item-text"><Marked text={item.text} ranges={item.highlights} /></div>
              </div>
            ))}
            {snippets.length === 0 && loaded.outline.map(turn => (
              <div key={turn.turn} className="sf-turn">
                {turn.prompt !== '' && <div className="sf-turn-prompt">{turn.prompt}</div>}
                {turn.response !== '' && <div className="sf-turn-response">{turn.response}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

/** The overlay entry: always mounted for the highlight style, the dialog only while open. */
export function Palette(props: PaletteProps): ReactNode {
  const state = props.useFinder(snapshot => snapshot);
  const archivedIds = props.useWorkspaces(snapshot => snapshot.archivedSessionIds ?? NO_ARCHIVED);
  const archived = useMemo(() => new Set(archivedIds), [archivedIds]);
  return (
    <Fragment>
      <style>{paletteCss}</style>
      <Modal open={state.open} onClose={props.close} title={props.t('dialog')} headless className="sf-dialog" shortcutModal="session-finder">
        <PaletteBody key={state.session} {...props} archived={archived} />
      </Modal>
    </Fragment>
  );
}
