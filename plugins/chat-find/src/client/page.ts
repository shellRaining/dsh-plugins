// How the searched text sits on the page: whether a match is on screen, folded
// away or hidden for good, how to reveal and scroll to it, what is not loaded
// yet, and the highlights. DSH has no public API for this, so it reads DSH's
// markup, like panes.ts; when a selector stops matching, the bar finds nothing.
//
// Folded turn processes are rendered with `hidden="until-found"` and expand on
// `beforematch`, the mechanism a browser's own find uses. Revealing here follows
// the HTML algorithm for it: fire `beforematch`, drop the attribute, open closed
// <details> ancestors.

/** Scroll containers of a conversation and of a file preview. */
const SCROLLER = '[data-conversation-scroll], [data-textpreview-body]';
/** A file preview's button for the part it has not read yet; it is disabled while reading. */
const UNREAD = '[data-textpreview-more]';
const COMPOSER = '[data-composer-seat]';
const SESSION = 'data-conversation-session';
/** The Chat view's aside, where the Session panel docks at the top-right corner the bar would take. */
const ASIDE = '[data-chat-aside]';
const SESSION_PANEL = 'aside[data-session-panel]';

export const HIGHLIGHT_ALL = 'chat-find-all';
export const HIGHLIGHT_CURRENT = 'chat-find-current';
/** Room left above a match for the bar, which floats over the transcript's top edge. */
const TOP_CLEARANCE = 64;
const MARGIN = 12;

export function sessionOf(root: Element): string | null {
  return root.closest(`[${SESSION}]`)?.getAttribute(SESSION) ?? null;
}

export function scrollerOf(root: Element): HTMLElement | null {
  return root.closest<HTMLElement>(SCROLLER);
}

/** The element whose subtree changes when the Session panel shows or hides; null outside the Chat view. */
export function asideOf(scroller: Element): Element | null {
  return scroller.querySelector(ASIDE);
}

/** Whether a file preview still has unread text, and whether it is reading it; null for a conversation or a whole file. */
export function unreadText(scroller: Element): { readonly loading: boolean } | null {
  const button = scroller.querySelector<HTMLButtonElement>(UNREAD);
  return button === null ? null : { loading: button.disabled };
}

export function readMore(scroller: Element): void {
  scroller.querySelector<HTMLButtonElement>(UNREAD)?.click();
}

/**
 * Where the bar hangs, in viewport coordinates: `gap` below the text's top
 * edge, and `gap` left of its scrollbar or of a shown Session panel. `width` is
 * the room it has there.
 */
export function barCorner(scroller: HTMLElement, gap: number): { top: number; right: number; width: number } {
  const box = scroller.getBoundingClientRect();
  let right = box.left + scroller.clientWidth - gap;
  const panel = scroller.querySelector(SESSION_PANEL);
  if (panel !== null && panel.checkVisibility()) {
    const rect = panel.getBoundingClientRect();
    if (rect.width > 0) right = Math.min(right, rect.left - gap);
  }
  return { top: box.top + gap, right, width: right - box.left - gap };
}

/** The vertical strip of `scroller` not covered by the bar above or the composer below. */
function visibleStrip(scroller: Element): { top: number; bottom: number } {
  const box = scroller.getBoundingClientRect();
  const composer = scroller.querySelector(COMPOSER);
  const floor = composer === null ? box.bottom : Math.min(box.bottom, composer.getBoundingClientRect().top);
  const top = box.top + TOP_CLEARANCE;
  return { top, bottom: Math.max(top + 1, floor - MARGIN) };
}

/** How a match can be seen: on screen now, after revealing folded content, or not at all. */
export type Reach = 'shown' | 'folded' | 'gone';

const VISIBLE = { visibilityProperty: true } as const;

function closedDetails(element: Element): boolean {
  const parent = element.parentElement;
  return parent instanceof HTMLDetailsElement && !parent.open && element.localName !== 'summary';
}

/**
 * Screen-reader-only status labels (e.g. `.visuallyHidden` "运行中" / "失败" on tool rows):
 * 1px × 1px clipped boxes. Does NOT inspect `aria-hidden` so visible `.katex-html` stays searchable.
 */
function screenReaderClipped(element: Element, style: CSSStyleDeclaration): boolean {
  if (element.classList.contains('sr-only')) return true;
  const width = parseFloat(style.width);
  const height = parseFloat(style.height);
  if (!(width > 0 && width <= 1 && height > 0 && height <= 1)) return false;
  return style.overflowX === 'hidden' || style.overflowY === 'hidden'
    || style.overflowX === 'clip' || style.overflowY === 'clip'
    || (style.clip !== '' && style.clip !== 'auto')
    || (style.clipPath !== '' && style.clipPath !== 'none');
}

/** Classifies matches during one search; cached per element, so build one per search. */
export class Visibility {
  private readonly memo = new Map<Element, Reach>();

  constructor(private readonly root: Element) {}

  ofRange(range: Range): Reach {
    const start = this.ofNode(range.startContainer);
    if (start === 'gone') return 'gone';
    const end = range.endContainer === range.startContainer ? start : this.ofNode(range.endContainer);
    return end === 'gone' ? 'gone' : start === 'folded' || end === 'folded' ? 'folded' : 'shown';
  }

  private ofNode(node: Node): Reach {
    const parent = node.parentElement;
    if (parent === null) return 'gone';
    const reach = this.of(parent);
    if (reach !== 'shown') return reach;
    return parent.checkVisibility(VISIBLE) ? 'shown' : 'gone';
  }

  private of(element: Element): Reach {
    const known = this.memo.get(element);
    if (known !== undefined) return known;
    let reach: Reach;
    const parent = element.parentElement;
    const above = element === this.root || parent === null ? 'shown' : this.of(parent);
    if (above === 'gone') {
      reach = 'gone';
    } else if (element.getAttribute('hidden') === 'until-found' || closedDetails(element)) {
      reach = 'folded';
    } else {
      const style = getComputedStyle(element);
      reach = element.hasAttribute('hidden') || style.display === 'none' || style.visibility === 'hidden'
        || screenReaderClipped(element, style)
        ? 'gone'
        : above;
    }
    this.memo.set(element, reach);
    return reach;
  }
}

/**
 * Open the folded ancestors of a match.
 * @returns whether anything was opened.
 */
export function reveal(range: Range, root: Element): boolean {
  let opened = false;
  const stop = root.parentElement;
  for (let element = range.startContainer.parentElement; element !== null && element !== stop; element = element.parentElement) {
    if (element.getAttribute('hidden') === 'until-found') {
      element.dispatchEvent(new Event('beforematch', { bubbles: true }));
      element.removeAttribute('hidden');
      opened = true;
    }
    const parent = element.parentElement;
    if (parent instanceof HTMLDetailsElement && closedDetails(element)) {
      parent.open = true;
      opened = true;
    }
  }
  return opened;
}

function scrollable(element: Element, axis: 'x' | 'y'): boolean {
  const overflow = axis === 'x'
    ? element.scrollWidth > element.clientWidth && getComputedStyle(element).overflowX
    : element.scrollHeight > element.clientHeight && getComputedStyle(element).overflowY;
  return overflow === 'auto' || overflow === 'scroll';
}

/** Move inner scrollers (code blocks, tool output panes) so the match is inside each. */
function scrollInner(range: Range, scroller: Element): void {
  for (let element = range.startContainer.parentElement; element !== null && element !== scroller; element = element.parentElement) {
    const box = element.getBoundingClientRect();
    const rect = range.getBoundingClientRect();
    if (scrollable(element, 'x') && (rect.left < box.left || rect.right > box.right)) {
      element.scrollBy({ left: rect.left + rect.width / 2 - (box.left + box.width / 2), behavior: 'instant' });
    }
    if (scrollable(element, 'y') && (rect.top < box.top || rect.bottom > box.bottom)) {
      element.scrollBy({ top: rect.top + rect.height / 2 - (box.top + box.height / 2), behavior: 'instant' });
    }
  }
}

/** Bring a match into view: nothing moves when it is already visible, otherwise it is centred. */
export function scrollToRange(range: Range, root: Element): void {
  const scroller = scrollerOf(root);
  const rect = range.getBoundingClientRect();
  if (scroller === null || (rect.width === 0 && rect.height === 0)) {
    range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'instant' });
    return;
  }
  scrollInner(range, scroller);
  const strip = visibleStrip(scroller);
  const moved = range.getBoundingClientRect();
  if (moved.top >= strip.top && moved.bottom <= strip.bottom) return;
  scroller.scrollBy({ top: moved.top + moved.height / 2 - (strip.top + strip.bottom) / 2, behavior: 'instant' });
}

/** Index of the first match at or below the top of the visible strip, or 0. */
export function firstInView(ranges: readonly Range[], root: Element): number {
  const scroller = scrollerOf(root);
  if (scroller === null) return 0;
  const { top } = visibleStrip(scroller);
  const index = ranges.findIndex((range) => {
    const rect = range.getBoundingClientRect();
    return (rect.width > 0 || rect.height > 0) && rect.bottom > top;
  });
  return Math.max(index, 0);
}

export function paint(ranges: readonly Range[], current: Range | undefined): void {
  // Browsers without the Highlight API still count and scroll, they only show no highlight.
  if (!('highlights' in CSS)) return;
  const registry = CSS.highlights;
  if (ranges.length === 0) {
    registry.delete(HIGHLIGHT_ALL);
    registry.delete(HIGHLIGHT_CURRENT);
    return;
  }
  registry.set(HIGHLIGHT_ALL, new Highlight(...ranges));
  if (current === undefined) {
    registry.delete(HIGHLIGHT_CURRENT);
    return;
  }
  const highlight = new Highlight(current);
  highlight.priority = 1;
  registry.set(HIGHLIGHT_CURRENT, highlight);
}

/**
 * Tints of the accent color under unchanged text. The brand color is no base:
 * themes such as dsh-fluent-theme make it near white in the dark scheme, where
 * text on a solid fill of it is unreadable.
 */
export function highlightCss(): string {
  return `
::highlight(${HIGHLIGHT_ALL}) { background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 25%, transparent); }
::highlight(${HIGHLIGHT_CURRENT}) { background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 60%, transparent); }
@media (forced-colors: active) {
  ::highlight(${HIGHLIGHT_ALL}) { background-color: Mark; color: MarkText; }
  ::highlight(${HIGHLIGHT_CURRENT}) { background-color: Highlight; color: HighlightText; }
}`;
}
