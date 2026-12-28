// One request's view of DSH's full-text index (`ctx.sessionSearch`): pages
// through its results and keeps track of how much history it covered.
import type { Coverage } from '../shared/protocol.ts';
import type { SearchHit, SearchMatch, SearchRequest, SessionSearch } from './types.ts';

/** Pages one term may take when every Session holding it is needed. */
const MAX_PAGES = 20;

/** Write folded words in the index's query language, where a quoted span is one term. */
export function termsText(words: readonly string[]): string {
  return words.map(word => word.includes('"') ? word : `"${word}"`).join(' ');
}

export class FullText {
  private updating = false;
  private progress: Coverage['progress'] = null;

  /**
   * @param signal - ends the request's index reads.
   * @param continuation - the request repeats an earlier one, so the index need not look for new Sessions again.
   */
  constructor(
    private readonly service: SessionSearch,
    private readonly signal: AbortSignal,
    private continuation: boolean,
  ) {}

  coverage(): Coverage {
    return { updating: this.updating, progress: this.progress };
  }

  /** The best Sessions for a request, best first, as many as the index returns at once. */
  async best(request: SearchRequest): Promise<{ hits: SearchHit[]; more: boolean }> {
    const options = { signal: this.signal, preferContentExcerpt: true, continuation: this.continuation };
    this.continuation = true;
    const hits: SearchHit[] = [];
    for await (const frame of this.service.stream({ ...request, limit: this.service.capabilities().maxLimit }, options)) {
      if (frame.type === 'matches') {
        hits.push(...frame.items);
        continue;
      }
      if (!frame.complete) {
        const state = frame.progress?.state ?? 'indexing';
        const counts = frame.progress?.counts;
        if (state === 'indexing') this.updating = true;
        if (counts !== undefined && counts.indexed < counts.total) this.progress = counts;
      }
      return { hits, more: frame.hasMore };
    }
    return { hits, more: false };
  }

  /** Every Session matching a request, in no useful order across pages. */
  async all(request: SearchRequest): Promise<SearchHit[]> {
    const hits: SearchHit[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const seen = hits.map(hit => hit.sessionId);
      const next = await this.best({ ...request, excludeSessionIds: [...request.excludeSessionIds ?? [], ...seen] });
      hits.push(...next.hits);
      if (!next.more || next.hits.length === 0) break;
    }
    return hits;
  }

  /** The best matches inside one Session. */
  async within(sessionId: string, request: Pick<SearchRequest, 'query' | 'fields' | 'eventTime'>, limit: number): Promise<readonly SearchMatch[]> {
    const { query, fields, eventTime } = request;
    const { items } = await this.service.searchSession({
      sessionId,
      query,
      limit: Math.min(limit, this.service.capabilities().maxLimit),
      ...fields === undefined ? {} : { fields },
      ...eventTime === undefined ? {} : { time: eventTime },
    }, { signal: this.signal });
    return items;
  }
}
