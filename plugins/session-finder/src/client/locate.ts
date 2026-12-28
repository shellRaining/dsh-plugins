// After a Session opens in the main view, bring the matched text into view and
// highlight it. DSH has no public "scroll to message" API, so this scopes
// lookup to `[data-conversation-variant="main"][data-conversation-session="…"]`
// `[data-chat-flow]`, uses `ctx.sessions.binding(id)?.session.loadThrough(seq)`
// to pull older history pages, and matches visible `data-chat-turn` rows.
import type { SessionsService } from './host.ts';

const HIGHLIGHT = 'session-finder-hit';
const DEADLINE_MS = 8000;
const POLL_MS = 120;
const SETTLE_MS = 50;
const FALLBACK_GRACE_MS = 600;
const HIGHLIGHT_MS = 4000;

export interface LocateTarget {
  readonly seq?: number | undefined;
  readonly turn: number | null;
  readonly locateText: string;
  readonly locateAnchor: string;
}

interface HighlightRegistry {
  set(name: string, value: unknown): void;
  delete(name: string): void;
}

function highlights(): HighlightRegistry | undefined {
  const css = globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined;
  return css?.highlights;
}

function escapeAttr(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/["\\]/g, '\\$&');
}

function mainChatFlow(doc: Document, sessionId: string): HTMLElement | null {
  return doc.querySelector<HTMLElement>(
    `[data-conversation-variant="main"][data-conversation-session="${escapeAttr(sessionId)}"] [data-chat-flow]`,
  );
}

function visibleRow(element: HTMLElement): boolean {
  return element.closest('[hidden]') === null
    && element.closest('[role="dialog"]') === null
    && (element.offsetParent !== null || element.getClientRects().length > 0);
}

/** First visible text range under `root` containing `needle`, compared case-insensitively; covers the first `length` characters. */
function findVisibleRange(root: Element, needle: string, length: number, doc: Document): Range | undefined {
  const target = needle.toLowerCase();
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest('[hidden]') !== null) continue;
    const text = node.nodeValue ?? '';
    const at = text.toLowerCase().indexOf(target);
    if (at < 0) continue;
    const range = doc.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + Math.min(length, needle.length, text.length - at));
    return range;
  }
  return undefined;
}

/** Find a `[hidden]` element inside `root` whose text contains `needle` (a collapsed process group or turn). */
function findHiddenHit(root: Element, needle: string, doc: Document): Element | undefined {
  const target = needle.toLowerCase();
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest('[hidden]') === null) continue;
    const text = node.nodeValue ?? '';
    if (text.toLowerCase().includes(target)) return node.parentElement ?? root;
  }
  return undefined;
}

/** Visible fallback row for a turn when the matched text lives inside a collapsed process group. */
function turnFallbackRow(flow: HTMLElement, turn: number, hiddenHit?: Element): HTMLElement | undefined {
  if (hiddenHit !== undefined) {
    const enclosing = hiddenHit.closest<HTMLElement>(
      `[data-chat-group][data-chat-turn="${turn}"], [data-chat-group-key][data-chat-turn="${turn}"]`,
    );
    if (enclosing !== null && visibleRow(enclosing)) return enclosing;
  }
  const group = [
    ...flow.querySelectorAll<HTMLElement>(
      `[data-chat-group][data-chat-turn="${turn}"]:not([hidden]):not([hidden] *), [data-chat-group-key][data-chat-turn="${turn}"]:not([hidden]):not([hidden] *)`,
    ),
  ].find(visibleRow);
  if (group !== undefined) return group;
  const processRow = [
    ...flow.querySelectorAll<HTMLElement>(
      `[data-chat-flow-kind="turn-process"][data-chat-turn="${turn}"]:not([hidden]):not([hidden] *)`,
    ),
  ].find(visibleRow);
  if (processRow !== undefined) return processRow;
  return [
    ...flow.querySelectorAll<HTMLElement>(`[data-chat-turn="${turn}"]:not([hidden]):not([hidden] *)`),
  ].find(visibleRow);
}

let activeHighlightTimer: ReturnType<typeof setTimeout> | undefined;
let activeHighlightCleanup: (() => void) | undefined;

function clearHighlight(): void {
  if (activeHighlightTimer !== undefined) {
    clearTimeout(activeHighlightTimer);
    activeHighlightTimer = undefined;
  }
  const cleanup = activeHighlightCleanup;
  activeHighlightCleanup = undefined;
  cleanup?.();
  highlights()?.delete(HIGHLIGHT);
}

function flash(range: Range, signal: AbortSignal): void {
  const registry = highlights();
  const Highlight = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (registry === undefined || Highlight === undefined || signal.aborted) return;
  clearHighlight();
  registry.set(HIGHLIGHT, new Highlight(range));
  const onAbort = (): void => { clearHighlight(); };
  signal.addEventListener('abort', onAbort, { once: true });
  activeHighlightCleanup = () => { signal.removeEventListener('abort', onAbort); };
  activeHighlightTimer = setTimeout(() => { clearHighlight(); }, HIGHLIGHT_MS);
}

function waitTick(ms: number, signal: AbortSignal, subscribe?: (listener: () => void) => () => void): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe: (() => void) | undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe?.();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    if (subscribe !== undefined) unsubscribe = subscribe(finish);
  });
}

/**
 * Scroll the main transcript of `sessionId` to a matched snippet and highlight it.
 * @param sessionId - target Session id opened in the main conversation view.
 * @param snippet - turn, event seq, matched term, and disambiguating anchor.
 * @param signal - aborts the search when the palette opens again or the plugin unloads.
 * @param sessions - optional client sessions service used to await `openState === 'open'` and page history.
 * @param doc - document root to query.
 */
export function locateInChat(
  sessionId: string,
  snippet: LocateTarget,
  signal: AbortSignal,
  sessions?: SessionsService,
  doc: Document = document,
): void {
  const { turn, seq, locateText: term, locateAnchor: anchor } = snippet;
  if (turn === null && term === '') return;
  // The index turns line breaks into spaces, so the long anchor may span two paragraphs; the one up to its first
  // space after the term does not.
  const gap = anchor.slice(term.length).search(/\s/);
  const short = gap < 0 ? anchor : anchor.slice(0, term.length + gap);
  const needles = [...new Set([anchor, short, term].filter(needle => needle !== ''))];

  void (async () => {
    const started = Date.now();
    let throughDone = false;
    let turnVisibleSince: number | undefined;

    while (!signal.aborted && Date.now() - started <= DEADLINE_MS) {
      const flow = mainChatFlow(doc, sessionId);
      const binding = sessions?.binding(sessionId);
      const snapshot = binding?.session.getSnapshot();

      if (snapshot?.openState === 'error') return;

      const isOpen = binding === undefined ? flow !== null : snapshot?.openState === 'open';
      if (flow !== null && isOpen) {
        const selector = turn === null
          ? '[data-chat-turn]:not([hidden]):not([hidden] *)'
          : `[data-chat-turn="${turn}"]:not([hidden]):not([hidden] *)`;
        const rows = [...flow.querySelectorAll<HTMLElement>(selector)].filter(visibleRow);

        if (needles.length === 0) {
          const target = turn === null ? rows[0] : (turnFallbackRow(flow, turn) ?? rows[0]);
          if (target !== undefined) {
            target.scrollIntoView({ block: 'center' });
            return;
          }
        } else {
          const highlightLength = term.length > 0 ? term.length : undefined;
          for (const needle of needles) {
            for (const row of rows) {
              const range = findVisibleRange(row, needle, highlightLength ?? needle.length, doc);
              if (range === undefined) continue;
              (range.startContainer.parentElement ?? row).scrollIntoView({ block: 'center' });
              flash(range, signal);
              return;
            }
          }
        }

        if (turn !== null && needles.length > 0) {
          const turnNodes = [...flow.querySelectorAll<HTMLElement>(`[data-chat-turn="${turn}"]`)];
          let hiddenHit: Element | undefined;
          for (const needle of needles) {
            for (const node of turnNodes) {
              hiddenHit = findHiddenHit(node, needle, doc);
              if (hiddenHit !== undefined) break;
            }
            if (hiddenHit !== undefined) break;
          }
          if (hiddenHit !== undefined) {
            const fallback = turnFallbackRow(flow, turn, hiddenHit);
            if (fallback !== undefined) {
              fallback.scrollIntoView({ block: 'center' });
              return;
            }
          }
        }

        const turnInDom = turn !== null && flow.querySelector(`[data-chat-turn="${turn}"]`) !== null;
        if (binding !== undefined && (!turnInDom || !throughDone)) {
          const session = binding.session;
          const snap = session.getSnapshot();
          if (snap.openState === 'open' && snap.loadingOlder !== true) {
            if (seq !== undefined && typeof session.loadThrough === 'function') {
              if (!throughDone) {
                try {
                  if (snap.historyLoadStatus === 'pendingConsumption' && typeof session.consumeOlder === 'function') {
                    session.consumeOlder();
                  }
                  await session.loadThrough(seq);
                } catch {
                  throughDone = true;
                }
                if (signal.aborted) return;
                if (session.getSnapshot().loadingOlder !== true) throughDone = true;
                await waitTick(SETTLE_MS, signal);
                continue;
              }
            } else if (!turnInDom && typeof session.loadOlder === 'function') {
              if (snap.historyLoadStatus === 'pendingConsumption' && typeof session.consumeOlder === 'function') {
                session.consumeOlder();
                await waitTick(SETTLE_MS, signal);
                continue;
              }
              if (snap.hasMore !== false && snap.historyLoadStatus !== 'error') {
                try {
                  await session.loadOlder();
                } catch {
                  throughDone = true;
                }
                if (signal.aborted) return;
                await waitTick(SETTLE_MS, signal);
                continue;
              }
              throughDone = true;
            } else {
              throughDone = true;
            }
          }
        } else if (binding === undefined) {
          throughDone = true;
        }

        if (turn !== null && rows.length > 0 && throughDone) {
          turnVisibleSince ??= Date.now();
          if (Date.now() - turnVisibleSince >= FALLBACK_GRACE_MS || Date.now() - started > DEADLINE_MS / 2) {
            const fallback = turnFallbackRow(flow, turn) ?? rows[0];
            fallback?.scrollIntoView({ block: 'center' });
            return;
          }
        }
      }

      const subscribe = binding === undefined ? undefined : (listener: () => void) => binding.session.subscribe(listener);
      await waitTick(POLL_MS, signal, subscribe);
    }
  })();
}

export { locateInChat as locate };

/** Style for the temporary highlight; rendered by the overlay component. */
export const highlightCss = `::highlight(${HIGHLIGHT}) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent); color: inherit; }`;
