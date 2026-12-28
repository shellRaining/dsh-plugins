// One find session over one place: owns the query, the matches and the current
// match, keeps them in step with the DOM, and reports a small view for the bar.
// A Finder lives as long as the bar is mounted; the place can change meanwhile.
import { firstInView, paint, reveal, scrollerOf, scrollToRange, sessionOf, Visibility } from './page.ts';
import { findRoot, PANE_ATTRIBUTES, paneBody, paneElement, samePlace, watchTarget, type Place } from './panes.ts';
import { findRanges, readBlocks, type Block, type TextCache } from './text.ts';

/** Matches beyond this are neither counted exactly nor highlighted. */
const MAX_MATCHES = 2000;
/** Longest wait between a transcript change and the recount, also while a reply streams in. */
const REFRESH_MS = 200;
/** A revealed step may still be animating open; look again once it has settled. */
const SETTLE_MS = 350;

export interface FinderView {
  /** The searched pane was closed, collapsed or left the screen with its Session. */
  readonly gone: boolean;
  /** The place shows text the page holds. */
  readonly searchable: boolean;
  readonly total: number;
  /** Position of the current match, -1 without matches. */
  readonly index: number;
  /** More matches exist than were counted. */
  readonly capped: boolean;
  readonly sessionId: string | null;
  /** The text's scroll container, or the pane without one: where the bar anchors. */
  readonly scroller: HTMLElement | null;
}

export const EMPTY_VIEW: FinderView = { gone: false, searchable: true, total: 0, index: -1, capped: false, sessionId: null, scroller: null };

export class Finder {
  private readonly cache: TextCache = new WeakMap();
  private root: Element | null = null;
  private blocks: readonly Block[] = [];
  private dirty = true;
  private query = '';
  private ranges: Range[] = [];
  private capped = false;
  private index = -1;
  private observer: MutationObserver | null = null;
  private watched: Element | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by every navigation, so a pending scroll from an older one stands down. */
  private navigation = 0;
  private active = false;

  constructor(private place: Place, private readonly publish: (view: FinderView) => void) {}

  start(): void {
    this.active = true;
    this.refresh();
  }

  /** Search somewhere else with the same query; the first match on screen there becomes the current one. */
  moveTo(place: Place): void {
    if (samePlace(place, this.place)) return;
    this.place = place;
    this.navigation++;
    this.refresh();
  }

  /** Stop observing and clear the highlights; a later start() begins from an empty query. */
  dispose(): void {
    this.active = false;
    this.navigation++;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.observer?.disconnect();
    this.observer = null;
    this.watched = null;
    this.root = null;
    this.blocks = [];
    this.dirty = true;
    this.query = '';
    this.ranges = [];
    this.index = -1;
    paint([], undefined);
  }

  /** Search for a new query; the current match stays at or after the previous one, as in a browser. */
  setQuery(query: string): void {
    if (!this.active || query === this.query) return;
    const previous = this.query === '' ? undefined : this.ranges[this.index];
    this.query = query;
    this.sync();
    this.match();
    this.index = this.ranges.length === 0 ? -1 : previous === undefined ? this.firstVisible() : this.indexFrom(previous);
    this.show();
    this.activate();
  }

  /** Move to the next (1) or previous (-1) match, wrapping around. */
  step(delta: 1 | -1): void {
    if (!this.active || this.ranges.length === 0) return;
    const count = this.ranges.length;
    this.index = ((this.index + delta) % count + count) % count;
    this.show();
    this.activate();
  }

  /** Recount after the transcript changed; the current match keeps its place and nothing scrolls. */
  private refresh(): void {
    if (!this.active) return;
    const previous = this.ranges[this.index];
    const moved = this.sync();
    this.match();
    this.index = this.ranges.length === 0 ? -1
      : previous !== undefined && !moved ? this.indexFrom(previous) : this.firstVisible();
    this.show();
  }

  /**
   * Follow the text's element, which changes with the Session, the view or the pane's tab.
   * @returns whether it changed.
   */
  private sync(): boolean {
    const root = findRoot(this.place);
    const watched = watchTarget(this.place);
    if (watched !== this.watched) {
      this.observer?.disconnect();
      this.observer = new MutationObserver(records => { this.changed(records); });
      this.observer.observe(watched, {
        childList: true, subtree: true, characterData: true,
        ...this.place.kind === 'pane' ? { attributes: true, attributeFilter: PANE_ATTRIBUTES } : {},
      });
      this.watched = watched;
    }
    if (root === this.root) return false;
    this.root = root;
    this.dirty = true;
    return true;
  }

  private changed(records: readonly MutationRecord[]): void {
    const root = this.root;
    // Typing in the composer or a title change outside the text needs no recount, unless the place now shows another text.
    if (root !== null && root.isConnected && !records.some(record => root.contains(record.target)) && findRoot(this.place) === root) return;
    this.dirty = true;
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.refresh();
    }, REFRESH_MS);
  }

  private match(): void {
    const root = this.root;
    if (root === null || this.query === '') {
      this.ranges = [];
      this.capped = false;
      return;
    }
    if (this.dirty) {
      // A transcript behind another view (the trajectory tab) is not searched.
      this.blocks = root.checkVisibility() ? readBlocks(root, this.cache) : [];
      this.dirty = false;
    }
    const found = findRanges(this.blocks, this.query, MAX_MATCHES);
    const visibility = new Visibility(root);
    this.ranges = found.ranges.filter(range => visibility.ofRange(range) !== 'gone');
    this.capped = found.capped;
  }

  /** First match starting at or after `previous`, wrapping to the first. */
  private indexFrom(previous: Range): number {
    const index = this.ranges.findIndex((range) => {
      try {
        return range.compareBoundaryPoints(Range.START_TO_START, previous) >= 0;
      } catch {
        return false; // the previous match left the document
      }
    });
    return Math.max(index, 0);
  }

  private firstVisible(): number {
    return this.root === null ? 0 : firstInView(this.ranges, this.root);
  }

  private show(): void {
    paint(this.ranges, this.ranges[this.index]);
    const root = this.root;
    this.publish({
      gone: this.place.kind === 'pane' && paneElement(this.place) === null,
      searchable: root !== null,
      total: this.ranges.length,
      index: this.index,
      capped: this.capped,
      sessionId: root === null ? null : sessionOf(root),
      scroller: root === null ? paneBody(this.place) : scrollerOf(root),
    });
  }

  /** Reveal and scroll to the current match. */
  private activate(): void {
    const range = this.ranges[this.index];
    const root = this.root;
    if (range === undefined || root === null) return;
    const navigation = ++this.navigation;
    const current = (): boolean => this.active && navigation === this.navigation;
    if (new Visibility(root).ofRange(range) !== 'folded' || !reveal(range, root)) {
      scrollToRange(range, root);
      return;
    }
    // The revealed step renders on the next frames and may animate open.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!current()) return;
      scrollToRange(range, root);
      setTimeout(() => { if (current()) scrollToRange(range, root); }, SETTLE_MS);
    }));
  }
}
