// The find bar. Pure presentation over injected callbacks: it keeps the query
// and drives one Finder, which owns the matches, highlights and scrolling.
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { EMPTY_VIEW, Finder, type FinderView } from './finder.ts';
import type { PanelInfo, SelectorHook, Translate } from './host.ts';
import { asideOf, barCorner, readMore, unreadText } from './page.ts';
import { paneBody } from './panes.ts';
import type { FindState } from './store.ts';
import { barCss } from './styles.ts';

/** Distance between the bar and the text's top and right edges. */
const GAP = 12;
/** How long the note on a pane that cannot be searched stays. */
const REFUSED_MS = 2500;
/** The Session panel slides open or closed over this long; place the bar again once it has. */
const PANEL_MOTION_MS = 200;

export interface HistoryState {
  readonly hasMore: boolean;
  readonly loading: boolean;
}

export interface FindOverlayProps {
  readonly t: Translate;
  readonly useFind: SelectorHook<FindState>;
  readonly usePanelInfo: SelectorHook<PanelInfo>;
  readonly close: () => void;
  readonly dismissRefused: () => void;
  /** The query of the bar's previous opening. */
  readonly recall: () => string;
  readonly remember: (query: string) => void;
  readonly history: (sessionId: string) => HistoryState | null;
  readonly loadOlder: (sessionId: string) => Promise<void>;
}

interface Corner {
  readonly top: number;
  readonly right: number;
  readonly maxWidth: number;
}

/** The bar's fixed position over a scroll container; it never grows wider than a narrow pane. */
function cornerOf(scroller: HTMLElement): Corner {
  const { top, right, width } = barCorner(scroller, GAP);
  return { top, right: Math.max(GAP, document.documentElement.clientWidth - right), maxWidth: width };
}

function countText(t: Translate, term: string, view: FinderView): string {
  if (!view.searchable) return t('refused');
  if (term === '') return '';
  if (view.total === 0) return t('none');
  return `${view.index + 1}/${view.total}${view.capped ? '+' : ''}`;
}

function FindBar(props: FindOverlayProps): ReactNode {
  const { t } = props;
  const request = props.useFind(state => state.request);
  const seed = props.useFind(state => state.seed);
  const place = props.useFind(state => state.place);
  /** The field's text. */
  const [query, setQuery] = useState(() => seed ?? props.recall());
  /** What is searched: the field's text outside input-method composition. */
  const [term, setTerm] = useState(query);
  const [view, setView] = useState<FinderView>(EMPTY_VIEW);
  const [finder] = useState(() => new Finder(place, setView));
  const [corner, setCorner] = useState<Corner | null>(null);
  const [loading, setLoading] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openedWith = useRef(request);
  const returnFocus = useRef<Element | null>(document.activeElement);
  const alive = useRef(true);

  // Before the first paint, so the bar appears at its place over the text.
  useLayoutEffect(() => {
    finder.start();
    return () => { finder.dispose(); };
  }, [finder]);

  useLayoutEffect(() => { finder.moveTo(place); }, [finder, place]);

  // The pane was closed or collapsed, or its Session left the screen.
  useEffect(() => { if (view.gone) props.close(); }, [view.gone]);

  useEffect(() => {
    finder.setQuery(term);
    props.remember(term);
  }, [finder, term]);

  // Every open request focuses the field; a later one with selected text searches that text.
  useEffect(() => {
    const input = inputRef.current;
    if (input === null) return;
    // A request made from another pane also decides where closing returns to.
    if (barRef.current?.contains(document.activeElement) !== true) returnFocus.current = document.activeElement;
    if (request !== openedWith.current && seed !== null && seed !== input.value) {
      input.value = seed;
      setQuery(seed);
      setTerm(seed);
    }
    input.focus();
    input.select();
  }, [request]);

  // Closing hands the keyboard back to where it was, typically the composer.
  useEffect(() => () => {
    alive.current = false;
    const target = returnFocus.current;
    if (target instanceof HTMLElement && target.isConnected && target !== document.body) target.focus({ preventScroll: true });
  }, []);

  const scroller = view.scroller;
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar === null || scroller === null) {
      setCorner(null);
      return undefined;
    }
    const update = (): void => { setCorner(cornerOf(scroller)); };
    let settle: ReturnType<typeof setTimeout> | undefined;
    const panelMoved = (): void => {
      update();
      clearTimeout(settle);
      settle = setTimeout(update, PANEL_MOTION_MS);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(scroller);
    const aside = asideOf(scroller);
    const panel = new MutationObserver(panelMoved);
    // Dragging a floating pane only changes its style.
    const float = scroller.closest('[data-dockkit-float]');
    if (float !== null) panel.observe(float, { attributes: true, attributeFilter: ['style'] });
    if (aside !== null) panel.observe(aside, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-session-panel', 'hidden'] });
    window.addEventListener('resize', update);
    return () => {
      clearTimeout(settle);
      resize.disconnect();
      panel.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [scroller]);

  const history = view.sessionId === null ? null : props.history(view.sessionId);
  const unread = view.sessionId === null && scroller !== null && view.searchable ? unreadText(scroller) : null;
  const loadOlder = (): void => {
    const sessionId = view.sessionId;
    if (sessionId === null) return;
    setLoading(true);
    props.loadOlder(sessionId).catch((reason: unknown) => {
      console.warn('[chat-find] loading earlier messages failed', reason);
    }).finally(() => { if (alive.current) setLoading(false); });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      // Consumed here so the conversation's double-Escape stop does not count it.
      event.preventDefault();
      event.stopPropagation();
      props.close();
      return;
    }
    const step = event.key === 'Enter' || event.key === 'F3'
      || (event.code === 'KeyG' && (event.metaKey || event.ctrlKey) && !event.altKey);
    if (!step) return;
    event.preventDefault();
    finder.step(event.shiftKey ? -1 : 1);
  };

  // Buttons keep the focus in the field, so typing and Enter continue where they were.
  const keepFocus = (event: { preventDefault(): void }): void => { event.preventDefault(); };
  const empty = view.total === 0;

  return createPortal(
    <div ref={barRef} className="cf-bar" role="search" aria-label={t('label')} style={corner ?? undefined}>
      <input
        ref={inputRef}
        className="cf-input"
        value={query}
        placeholder={t('placeholder')}
        aria-label={t('label')}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          // Pinyin and other compositions are searched once committed, not letter by letter.
          if (!(event.nativeEvent as InputEvent).isComposing) setTerm(event.target.value);
        }}
        onCompositionEnd={(event) => { setTerm(event.currentTarget.value); }}
        onKeyDown={onKeyDown}
      />
      <span className="cf-count" aria-live="polite">{countText(t, term, view)}</span>
      {term !== '' && history?.hasMore === true && (
        <Button
          variant="ghost"
          size="sm"
          className="cf-older"
          title={t('older.hint')}
          disabled={loading || history.loading}
          onMouseDown={keepFocus}
          onClick={loadOlder}
        >
          {t('older')}
        </Button>
      )}
      {term !== '' && unread !== null && (
        <Button
          variant="ghost"
          size="sm"
          className="cf-older"
          title={t('more.hint')}
          disabled={unread.loading}
          onMouseDown={keepFocus}
          onClick={() => { if (scroller !== null) readMore(scroller); }}
        >
          {t('more')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        icon={<IconChevronUpOutlineRegular size={16} />}
        aria-label={t('previous')}
        title={t('previous')}
        disabled={empty}
        onMouseDown={keepFocus}
        onClick={() => { finder.step(-1); }}
      />
      <Button
        variant="ghost"
        size="sm"
        icon={<IconChevronDownOutlineRegular size={16} />}
        aria-label={t('next')}
        title={t('next')}
        disabled={empty}
        onMouseDown={keepFocus}
        onClick={() => { finder.step(1); }}
      />
      <Button
        variant="ghost"
        size="sm"
        icon={<IconCloseOutlineRegular size={16} />}
        aria-label={t('close')}
        title={t('close')}
        onMouseDown={keepFocus}
        onClick={props.close}
      />
    </div>,
    // Floating and full-screen panes lie above the overlay layer.
    document.body,
  );
}

/** Tells for a moment that the pane under the focus cannot be searched, so the shortcut does not seem broken. */
function RefusedNote(props: FindOverlayProps): ReactNode {
  const refused = props.useFind(state => state.refused);
  useEffect(() => {
    if (refused === null) return undefined;
    const timer = setTimeout(props.dismissRefused, REFUSED_MS);
    return () => { clearTimeout(timer); };
  }, [refused]);
  const body = refused === null ? null : paneBody(refused.place);
  if (body === null) return null;
  return createPortal(<div className="cf-bar cf-note" role="status" style={cornerOf(body)}>{props.t('refused')}</div>, document.body);
}

/** The overlay entry: the styles stay mounted, the bar only while open. */
export function FindOverlay(props: FindOverlayProps): ReactNode {
  const open = props.useFind(state => state.open);
  const panel = props.usePanelInfo(info => info.activePanelId);
  return (
    <Fragment>
      <style>{barCss}</style>
      {open && panel === null && <FindBar {...props} />}
      <RefusedNote {...props} />
    </Fragment>
  );
}
