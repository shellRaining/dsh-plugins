// The in-memory search corpus: one document per Session with its extracted
// fragments and their folded text. It owns the invariants (fragments in seq
// order, watermark only grows within one extraction) and nothing about where
// the events come from or how queries rank them.
import type { FragmentSource } from '../shared/protocol.ts';
import { extractEvents, initialState, type ExtractState, type Fragment } from './extract.ts';
import { fold } from './text.ts';
import type { LogEvent, SessionHeader } from './types.ts';

export interface IndexedFragment extends Fragment {
  readonly folded: string;
}

export interface SessionDoc {
  readonly id: string;
  readonly cwd: string;
  readonly createdAt: number;
  readonly parent: string | null;
  /** Subagent and side-chat Sessions; never listed on their own, their text joins the root Session. */
  readonly subagent: boolean;
  /** Which sources this document was extracted with. */
  sourcesKey: string;
  /** Persistence change token of the last read, or null before the first read. */
  revision: string | null;
  /** Next log seq to read. */
  watermark: number;
  state: ExtractState;
  fragments: IndexedFragment[];
  /** Latest time of anything indexed, for time filters and ordering. */
  lastActivity: number;
}

export function sourcesKey(sources: readonly FragmentSource[]): string {
  return [...sources].sort().join(',');
}

/**
 * Whether a Session's text joins the Session it came from instead of being
 * listed: subagent children and side conversations, the two origins the DSH
 * Session list hides.
 */
export function joinsParent(header: SessionHeader): boolean {
  return header.origin === 'subagent' || header.origin === 'side';
}

export function indexFragment(fragment: Fragment): IndexedFragment {
  return { ...fragment, folded: fold(fragment.text) };
}

export function newDoc(header: SessionHeader, key: string): SessionDoc {
  return {
    id: header.id,
    cwd: header.cwd ?? '',
    createdAt: header.createdAt,
    parent: header.parentSession ?? null,
    subagent: joinsParent(header),
    sourcesKey: key,
    revision: null,
    watermark: 0,
    state: initialState(),
    fragments: [],
    lastActivity: header.createdAt,
  };
}

export class Corpus {
  readonly docs = new Map<string, SessionDoc>();
  /** Increments whenever a title or the document set changes; the title matcher rebuilds on change. */
  titleVersion = 0;

  /**
   * Extract events into a document and advance its watermark.
   * @param doc - target document; its `sourcesKey` decides which fragments are kept.
   * @param events - consecutive events starting at `doc.watermark`.
   * @param inheritedEventCount - fork-inherited prefix length of the Session.
   * @param sources - sources to keep, matching `doc.sourcesKey`.
   */
  ingest(doc: SessionDoc, events: readonly LogEvent[], inheritedEventCount: number, sources: ReadonlySet<FragmentSource>): void {
    const fresh = events.filter(event => event.seq >= doc.watermark);
    if (fresh.length === 0) return;
    const titleBefore = doc.state.title;
    for (const fragment of extractEvents(doc.state, fresh, inheritedEventCount)) {
      // A subagent's own words are subagent text from the root Session's point of view.
      const source: FragmentSource = doc.subagent ? 'subagent' : fragment.source;
      if (!sources.has(source)) continue;
      doc.fragments.push(indexFragment({ ...fragment, source }));
      doc.lastActivity = Math.max(doc.lastActivity, fragment.time);
    }
    doc.lastActivity = Math.max(doc.lastActivity, doc.state.lastPrompt);
    const last = fresh[fresh.length - 1];
    if (last !== undefined) doc.watermark = last.seq + 1;
    if (titleBefore !== doc.state.title) this.titleVersion++;
  }

  put(doc: SessionDoc): void {
    this.docs.set(doc.id, doc);
    this.titleVersion++;
  }

  delete(id: string): void {
    if (this.docs.delete(id)) this.titleVersion++;
  }

  /** Reset a document so the next read re-extracts it from seq 0 with a new source set. */
  reset(doc: SessionDoc, key: string): void {
    doc.sourcesKey = key;
    doc.revision = null;
    doc.watermark = 0;
    doc.state = initialState();
    doc.fragments = [];
    doc.lastActivity = doc.createdAt;
    this.titleVersion++;
  }

  /**
   * The Session a document's hits are reported under: itself, or for a subagent
   * Session its nearest listed ancestor.
   * @returns the root document, or undefined when the ancestry leaves the corpus.
   */
  rootOf(doc: SessionDoc): SessionDoc | undefined {
    let current: SessionDoc | undefined = doc;
    for (let depth = 0; current?.subagent === true && depth < 16; depth++) {
      current = current.parent === null ? undefined : this.docs.get(current.parent);
    }
    return current?.subagent === false ? current : undefined;
  }
}
