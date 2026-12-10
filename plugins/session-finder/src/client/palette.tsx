// The search palette. Pure presentation over injected callbacks: it holds the
// query, the current results and the selection, and asks the Host for results
// and previews; opening a Session is the injected `open` callback's job.
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { MatchSource, PreviewResult, SearchResult, SessionHit, Snippet, TextRange } from '../shared/protocol.ts';
import type { FinderApi } from './api.ts';
import { FinderError } from './api.ts';
import type { SelectorHook, Translate, WorkspaceSnapshot } from './host.ts';
import type { FinderState } from './store.ts';
import { paletteCss } from './styles.ts';

const SEARCH_DEBOUNCE_MS = 120;
const PREVIEW_DEBOUNCE_MS = 90;
const REFRESH_WHILE_INDEXING_MS = 2000;
const NO_ARCHIVED: readonly string[] = [];

export interface PaletteProps {
  readonly t: Translate;
  readonly useFinder: SelectorHook<FinderState>;
  readonly useWorkspaces: SelectorHook<WorkspaceSnapshot>;
  readonly api: FinderApi;
  readonly close: () => void;
  readonly open: (hit: SessionHit, snippet: Snippet | undefined, archived: boolean) => void;
  readonly openSettings: (() => void) | undefined;
  readonly includeArchived: () => boolean;
  readonly maxResults: () => number;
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
  return new Intl.DateTimeFormat(language, { year: 'numeric', month: 'numeric', day: 'numeric' }).format(time);
}

function SearchIcon(): ReactNode {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="m13.2 13.2 3.6 3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function statusText(t: Translate, result: SearchResult | null): string {
  const index = result?.index;
  if (index === undefined) return '';
  switch (index.state) {
    case 'starting': return t('status.starting');
    case 'indexing': return t('status.indexing', { done: index.indexedSessions, total: index.totalSessions });
    case 'error': return t('status.error', { message: index.error ?? '' });
    case 'ready': return index.error === null
      ? t('status.ready', { count: index.totalSessions })
      : t('status.error', { message: index.error });
  }
}

interface BodyProps extends Omit<PaletteProps, 'useFinder'> {
  readonly archived: ReadonlySet<string>;
}

function PaletteBody(props: BodyProps): ReactNode {
  const { t, api } = props;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [snippetIndex, setSnippetIndex] = useState(0);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [refresh, setRefresh] = useState(0);
  const composing = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const language = props.language();

  const includeArchived = props.includeArchived();
  const pageSize = props.maxResults();
  // Hidden archived Sessions would take places in the Host's page, so ask for enough rows to fill it.
  const limit = includeArchived ? undefined : Math.min(500, pageSize + props.archived.size);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.search(query, controller.signal, limit).then((value) => {
        setResult(value);
        setError(null);
      }, (reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof FinderError && reason.code === 'unavailable'
          ? t('error.unavailable')
          : t('error.generic', { message: reason instanceof Error ? reason.message : String(reason) }));
      });
    }, query === '' && refresh === 0 ? 0 : SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, query, refresh, t, limit]);

  // New results reset the selection; a refresh while indexing keeps the place.
  useEffect(() => { setSelected(0); setSnippetIndex(0); }, [query]);

  useEffect(() => {
    if (result === null || result.index.state === 'ready' || result.index.state === 'error') return undefined;
    const timer = setTimeout(() => { setRefresh(value => value + 1); }, REFRESH_WHILE_INDEXING_MS);
    return () => { clearTimeout(timer); };
  }, [result]);

  /** Matches this palette may show, and how many there are (a lower bound when the Host cut its page). */
  const { hits, matched, cut } = useMemo(() => {
    const all = result?.hits ?? [];
    const kept = includeArchived ? all : all.filter(hit => !props.archived.has(hit.sessionId));
    const hostCut = result !== null && result.total > all.length;
    return {
      hits: kept.slice(0, pageSize),
      matched: includeArchived ? (result?.total ?? 0) : kept.length,
      cut: hostCut && !includeArchived,
    };
  }, [result, props.archived, includeArchived, pageSize]);

  const current = hits[Math.min(selected, Math.max(hits.length - 1, 0))];
  const snippet = current?.snippets[Math.min(snippetIndex, Math.max(current.snippets.length - 1, 0))];

  useEffect(() => {
    if (current === undefined || snippet === undefined) {
      setPreview(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.preview(snippet.sessionId, current.sessionId, snippet.seq, query, controller.signal)
        .then(setPreview, () => { if (!controller.signal.aborted) setPreview(null); });
    }, PREVIEW_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, current, snippet, query]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, hits]);

  useEffect(() => {
    previewRef.current?.querySelector('[data-focus]')?.scrollIntoView({ block: 'nearest' });
  }, [preview]);

  const openCurrent = (hit: SessionHit | undefined, chosen: Snippet | undefined): void => {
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
    } else if (event.key === 'Tab' && current !== undefined && current.snippets.length > 1) {
      event.preventDefault();
      const count = current.snippets.length;
      setSnippetIndex(index => (index + (event.shiftKey ? count - 1 : 1)) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openCurrent(current, snippet);
    }
  };

  const summary = result?.query;
  const chips: string[] = [];
  if (summary?.time) chips.push(t('filter.time', { label: summary.time.label }));
  for (const name of summary?.workspaces ?? []) chips.push(t('filter.workspace', { name }));
  for (const word of summary?.excluded ?? []) chips.push(t('filter.excluded', { word }));

  const searching = (summary?.terms.length ?? 0) > 0 || chips.length > 0;
  const currentArchived = current !== undefined && props.archived.has(current.sessionId);

  return (
    <>
      <div className="sf-head">
        <div className="sf-input-row">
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
        </div>
        <div className="sf-chips">{chips.map(chip => <span key={chip} className="sf-chip">{chip}</span>)}</div>
      </div>
      <div className="sf-body">
        <div className="sf-list" ref={listRef} role="listbox" aria-label={t('dialog')}>
          {error !== null && <div className="sf-empty sf-error">{error}</div>}
          {error === null && result !== null && hits.length === 0 && <div className="sf-empty">{t('noResults')}</div>}
          {error === null && hits.length > 0 && (
            <div className="sf-section">
              {searching
                ? (cut || matched > hits.length
                    ? t('countLimited', { total: cut ? `${matched}+` : matched, shown: hits.length })
                    : t('count', { total: hits.length }))
                : t('recent')}
            </div>
          )}
          {error === null && hits.map((hit, index) => {
            const isCurrent = index === selected;
            const archived = props.archived.has(hit.sessionId);
            return (
              <button
                type="button"
                key={hit.sessionId}
                role="option"
                className="sf-hit"
                aria-selected={isCurrent}
                data-archived={archived || undefined}
                tabIndex={-1}
                onMouseDown={(event) => { event.preventDefault(); }}
                onClick={() => { openCurrent(hit, hit.snippets[isCurrent ? snippetIndex : 0]); }}
                onMouseEnter={() => { if (!isCurrent) { setSelected(index); setSnippetIndex(0); } }}
              >
                <div className="sf-title"><Marked text={hit.title || t('untitled')} ranges={hit.title ? hit.titleHighlights : []} /></div>
                <div className="sf-meta">
                  <span>{hit.workspace}</span>
                  <span>{relativeTime(hit.lastActivity, language)}</span>
                  {hit.hitCount > 0 && <span>{t('hits', { count: hit.hitCount })}</span>}
                  {hit.matched.filter((source: MatchSource) => source === 'title').map(source => (
                    <span key={source} className="sf-tag">{t(`source.${source}`)}</span>
                  ))}
                  {archived && <span className="sf-tag" data-kind="archived">{t('archived')}</span>}
                </div>
                {hit.snippets.length > 0 && (
                  <div className="sf-snippets">
                    {hit.snippets.map((item, at) => (
                      <div key={`${item.sessionId}:${item.seq}:${at}`} className="sf-snippet" data-current={(isCurrent && at === snippetIndex) || undefined}>
                        <span className="sf-snippet-source">{t(`source.${item.source}`)}</span>
                        <span className="sf-snippet-text"><Marked text={item.text} ranges={item.highlights} /></span>
                      </div>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
        <div className="sf-preview" ref={previewRef} aria-live="polite">
          {preview === null
            ? <div className="sf-empty">{snippet === undefined ? t('preview.empty') : t('preview.loading')}</div>
            : (
              <>
                <div className="sf-preview-title">{preview.title || t('untitled')}</div>
                {preview.items.map(item => (
                  <div key={`${item.seq}:${item.source}:${item.text.length}`} className="sf-item" data-focus={item.focus || undefined}>
                    <div className="sf-item-head">{t(`source.${item.source}`)} · {relativeTime(item.time, language)}</div>
                    <div className="sf-item-text"><Marked text={item.text} ranges={item.highlights} /></div>
                  </div>
                ))}
              </>
            )}
        </div>
      </div>
      <div className="sf-foot">
        <div className="sf-foot-hints">
          <span>{t('hint.move')}</span>
          <span>{t('hint.snippet')}</span>
          <span>{currentArchived ? t('hint.unarchive') : t('hint.open')}</span>
          <span>{t('hint.close')}</span>
        </div>
        <span className="sf-foot-status">
          {statusText(t, result)}
          {result !== null && searching ? ` · ${t('elapsed', { ms: result.elapsedMs })}` : ''}
        </span>
        {props.openSettings !== undefined && <button type="button" onClick={props.openSettings}>{t('settings')}</button>}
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
