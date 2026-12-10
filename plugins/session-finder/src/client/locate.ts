// After a Session opens in the main view, bring the matched text into view and
// highlight it. DSH has no public "scroll to message" API, so this reads the
// chat DOM: turn rows carry `data-chat-turn`, the transcript lives under
// `[data-chat-flow]`. It is best effort and bounded; when the markup changes
// the Session still opens, only the scroll and highlight are skipped.

const HIGHLIGHT = 'session-finder-hit';
const DEADLINE_MS = 8000;
const POLL_MS = 200;
const HIGHLIGHT_MS = 4000;

interface HighlightRegistry {
  set(name: string, value: unknown): void;
  delete(name: string): void;
}

function highlights(): HighlightRegistry | undefined {
  const css = globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined;
  return css?.highlights;
}

function visible(element: Element): boolean {
  return element instanceof HTMLElement && element.offsetParent !== null && element.closest('[role="dialog"]') === null;
}

/** First text range under `root` containing `needle`, compared case-insensitively; covers the first `length` characters. */
function findRange(root: Element, needle: string, length: number): Range | undefined {
  const target = needle.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const at = text.toLowerCase().indexOf(target);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + Math.min(length, needle.length));
    return range;
  }
  return undefined;
}

function scrollerOf(element: Element | null): HTMLElement | undefined {
  for (let node = element?.parentElement ?? null; node !== null; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return undefined;
}

function flash(range: Range): void {
  const registry = highlights();
  const Highlight = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (registry === undefined || Highlight === undefined) return;
  registry.set(HIGHLIGHT, new Highlight(range));
  setTimeout(() => { registry.delete(HIGHLIGHT); }, HIGHLIGHT_MS);
}

/**
 * Scroll the main transcript to a matched snippet and highlight it.
 * @param turn - turn number recorded with the snippet, or null.
 * @param term - the matched term; empty scrolls to the turn only.
 * @param anchor - the term plus the text after it, tried first because an earlier
 *   mention of the term in the same turn would otherwise win.
 * @param signal - aborts the search, e.g. when the palette opens again.
 */
export function locate(turn: number | null, term: string, anchor: string, signal: AbortSignal): void {
  if (turn === null && term === '') return;
  const started = Date.now();
  let pagedUp = false;
  const needles = [...new Set([anchor, term].filter(needle => needle !== ''))];
  const attempt = (): void => {
    if (signal.aborted || Date.now() - started > DEADLINE_MS) return;
    const rows = [...document.querySelectorAll(turn === null ? '[data-chat-flow] [data-chat-turn]' : `[data-chat-turn="${turn}"]`)]
      .filter(visible);
    for (const needle of needles) {
      for (const row of rows) {
        const range = findRange(row, needle, term.length);
        if (range === undefined) continue;
        (range.startContainer.parentElement ?? row).scrollIntoView({ block: 'center' });
        flash(range);
        return;
      }
    }
    const first = rows[0];
    if (turn !== null && first !== undefined && Date.now() - started > DEADLINE_MS / 2) {
      // The turn is on screen but the text is folded away (a collapsed step or card): show the turn.
      first.scrollIntoView({ block: 'start' });
      return;
    }
    if (rows.length === 0 && turn !== null) {
      // Older turns load when the transcript scrolls to its top.
      const scroller = scrollerOf(document.querySelector('[data-chat-flow]'));
      if (scroller !== undefined && (!pagedUp || scroller.scrollTop > 0)) {
        scroller.scrollTop = 0;
        pagedUp = true;
      }
    }
    setTimeout(attempt, POLL_MS);
  };
  setTimeout(attempt, POLL_MS);
}

/** Style for the temporary highlight; rendered by the overlay component. */
export const highlightCss = `::highlight(${HIGHLIGHT}) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent); color: inherit; }`;
