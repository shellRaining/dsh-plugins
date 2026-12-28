// Keeps the corpus equal to the Session logs. Two inputs feed it: periodic
// passes over the persistence listing (history, and Sessions other DSH
// processes changed) and the live `session/event` feed of this process. Both
// go through Corpus.ingest with a per-Session seq watermark, so an event is
// indexed once whichever input delivers it first.
import type { FragmentSource, IndexState, IndexStatus } from '../shared/protocol.ts';
import type { CachedSession, SessionCache } from './cache.ts';
import { Corpus, indexFragment, joinsParent, newDoc, sourcesKey, type SessionDoc } from './corpus.ts';
import type { LiveSession, LogEvent, Logger, PersistenceSnapshot, SessionHeader, SessionPersistence } from './types.ts';

const READ_CHUNK = 1000;
const CATCH_UP_DELAY_MS = 1500;
const FLUSH_DELAY_MS = 15_000;

const yieldToLoop = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fromCache(cached: CachedSession): SessionDoc {
  const fragments = cached.fragments.map(indexFragment);
  const last = fragments.reduce((time, fragment) => Math.max(time, fragment.time), cached.createdAt);
  return {
    id: cached.id,
    cwd: cached.cwd,
    createdAt: cached.createdAt,
    parent: cached.parent,
    subagent: cached.subagent,
    sourcesKey: cached.sourcesKey,
    revision: cached.revision,
    watermark: cached.watermark,
    state: cached.state,
    fragments,
    lastActivity: Math.max(last, cached.state.lastPrompt),
  };
}

function toCache(doc: SessionDoc): CachedSession {
  return {
    id: doc.id,
    cwd: doc.cwd,
    createdAt: doc.createdAt,
    parent: doc.parent,
    subagent: doc.subagent,
    sourcesKey: doc.sourcesKey,
    revision: doc.revision,
    watermark: doc.watermark,
    state: doc.state,
    fragments: doc.fragments.map(({ folded: _folded, ...fragment }) => fragment),
  };
}

export interface IndexerOptions {
  readonly corpus: Corpus;
  readonly persistence: SessionPersistence;
  readonly cache: SessionCache | undefined;
  /** Enabled sources, read at the start of every pass and live event. */
  readonly sources: () => FragmentSource[];
  readonly logger: Logger | undefined;
}

export class Indexer {
  private readonly abort = new AbortController();
  private running: Promise<void> | undefined;
  private again = false;
  private state: IndexState = 'starting';
  private error: string | null = null;
  private indexed = 0;
  private total = 0;
  private readonly dirty = new Set<string>();
  private readonly pending = new Map<string, SessionHeader>();
  private catchUpTimer: ReturnType<typeof setTimeout> | undefined;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private lastKey = '';

  constructor(private readonly options: IndexerOptions) {}

  status(): IndexStatus {
    return {
      state: this.state,
      indexedSessions: this.indexed,
      totalSessions: this.total,
      sources: this.options.sources(),
      error: this.error,
    };
  }

  /** Start a pass when the enabled sources changed since the last one. */
  refreshSources(): void {
    if (sourcesKey(this.options.sources()) !== this.lastKey) void this.sync();
  }

  /**
   * Bring every listed Session up to date. Concurrent calls share one pass and
   * request one more pass after it.
   */
  sync(): Promise<void> {
    if (this.running !== undefined) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.pass();
      } while (this.again && !this.abort.signal.aborted);
    })().finally(() => { this.running = undefined; });
    return this.running;
  }

  /** Index one event of a live Session in this process, or schedule a read when it skips ahead. */
  live(session: LiveSession, event: LogEvent): void {
    if (this.abort.signal.aborted || (session.header.cwd ?? '') === '') return;
    const sources = this.options.sources();
    const set = new Set(sources);
    if (joinsParent(session.header) && !set.has('subagent')) return;
    const doc = this.options.corpus.docs.get(session.id);
    if (doc !== undefined && doc.sourcesKey === sourcesKey(sources) && event.seq === doc.watermark) {
      this.options.corpus.ingest(doc, [event], session.inheritedEventCount, set);
      this.markDirty(doc.id);
      return;
    }
    if (doc === undefined || event.seq > doc.watermark || doc.sourcesKey !== sourcesKey(sources)) {
      this.pending.set(session.id, session.header);
      this.catchUpTimer ??= setTimeout(() => { void this.catchUp(); }, CATCH_UP_DELAY_MS);
    }
  }

  async dispose(): Promise<void> {
    this.abort.abort();
    if (this.catchUpTimer !== undefined) clearTimeout(this.catchUpTimer);
    if (this.flushTimer !== undefined) clearTimeout(this.flushTimer);
    await this.flush();
  }

  private async pass(): Promise<void> {
    const { corpus, persistence, cache } = this.options;
    const signal = this.abort.signal;
    const sources = this.options.sources();
    const key = sourcesKey(sources);
    const set = new Set(sources);
    // A changed source set re-reads every log; report that as indexing, not as a routine refresh.
    const rebuilding = this.lastKey !== '' && key !== this.lastKey;
    this.lastKey = key;
    let snapshots: readonly PersistenceSnapshot[];
    try {
      snapshots = await persistence.list({ signal });
    } catch (error) {
      if (signal.aborted) return;
      this.state = 'error';
      this.error = errorText(error);
      this.options.logger?.warn?.(`[session-finder] listing Sessions failed: ${this.error}`);
      return;
    }
    const listed = new Set(snapshots.map(snapshot => snapshot.header.id));
    const visible = snapshots.filter(snapshot => (snapshot.header.cwd ?? '') !== ''
      && (set.has('subagent') || !joinsParent(snapshot.header)));
    const visibleIds = new Set(visible.map(snapshot => snapshot.header.id));
    for (const id of [...corpus.docs.keys()]) {
      if (!visibleIds.has(id)) corpus.delete(id);
    }
    // By listed, not visible: a Session hidden only by the subagent switch keeps its cache.
    void cache?.prune(listed).catch((error: unknown) => {
      this.options.logger?.warn?.(`[session-finder] removing caches of deleted Sessions failed: ${errorText(error)}`);
    });
    this.total = visible.length;
    this.indexed = 0;
    if (rebuilding || this.state !== 'ready') this.state = 'indexing';
    let failures = 0;
    for (const snapshot of visible) {
      if (signal.aborted) return;
      try {
        await this.update(snapshot.header, snapshot, key, set);
      } catch (error) {
        if (signal.aborted) return;
        failures++;
        this.options.logger?.warn?.(`[session-finder] indexing ${snapshot.header.id} failed: ${errorText(error)}`);
      }
      this.indexed++;
      await yieldToLoop();
    }
    this.state = 'ready';
    this.error = failures === 0 ? null : `${failures} sessions could not be read`;
    await this.flush();
  }

  /** Load or create the Session's document and read whatever its log has beyond the watermark. */
  private async update(header: SessionHeader, snapshot: PersistenceSnapshot | undefined, key: string, set: ReadonlySet<FragmentSource>): Promise<void> {
    const { corpus, cache } = this.options;
    let doc = corpus.docs.get(header.id);
    if (doc === undefined) {
      const cached = await cache?.load(header.id);
      // A cache written before side conversations joined their parent classifies them as listed; re-read those.
      doc = cached !== undefined && cached.sourcesKey === key && cached.subagent === joinsParent(header)
        ? fromCache(cached)
        : newDoc(header, key);
      corpus.put(doc);
    } else if (doc.sourcesKey !== key) {
      corpus.reset(doc, key);
    }
    if (snapshot !== undefined) {
      let wasReset = false;
      if (doc.watermark > 0 && snapshot.eventCount !== undefined && snapshot.eventCount < doc.watermark) {
        corpus.reset(doc, key);
        wasReset = true;
      }
      const current = snapshot.eventCount !== undefined
        ? doc.watermark >= snapshot.eventCount
        : doc.revision === snapshot.revision;
      if (current) {
        doc.revision = snapshot.revision;
        if (wasReset) this.markDirty(doc.id);
        return;
      }
    }
    await this.readLog(doc, key, set);
    if (snapshot !== undefined) doc.revision = snapshot.revision;
    this.markDirty(doc.id);
  }

  private async readLog(doc: SessionDoc, key: string, set: ReadonlySet<FragmentSource>): Promise<void> {
    const signal = this.abort.signal;
    const handle = await this.options.persistence.open(doc.id, 'read', { signal });
    try {
      let checkedRollback = false;
      for (;;) {
        const { events } = await handle.read(doc.watermark, READ_CHUNK, { signal });
        if (events.length === 0) {
          if (!checkedRollback && doc.watermark > 0) {
            checkedRollback = true;
            const probe = await handle.read(doc.watermark - 1, 1, { signal });
            if (probe.events.length === 0) {
              this.options.corpus.reset(doc, key);
              continue;
            }
          }
          break;
        }
        const before = doc.watermark;
        this.options.corpus.ingest(doc, events, handle.inheritedEventCount, set);
        if (events.length < READ_CHUNK || doc.watermark === before) break;
        await yieldToLoop();
      }
    } finally {
      await handle.close();
    }
  }

  private async catchUp(): Promise<void> {
    this.catchUpTimer = undefined;
    const headers = [...this.pending.values()];
    this.pending.clear();
    const sources = this.options.sources();
    const key = sourcesKey(sources);
    const set = new Set(sources);
    for (const header of headers) {
      if (this.abort.signal.aborted) return;
      try {
        await this.update(header, undefined, key, set);
      } catch (error) {
        // A Session created moments ago may not be readable yet; the next live event or pass retries.
        this.options.logger?.info?.(`[session-finder] catching up ${header.id} failed: ${errorText(error)}`);
      }
    }
  }

  private markDirty(id: string): void {
    if (this.options.cache === undefined) return;
    this.dirty.add(id);
    this.flushTimer ??= setTimeout(() => { void this.flush(); }, FLUSH_DELAY_MS);
  }

  private async flush(): Promise<void> {
    if (this.flushTimer !== undefined) clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    const cache = this.options.cache;
    if (cache === undefined) return;
    const ids = [...this.dirty];
    this.dirty.clear();
    for (const id of ids) {
      const doc = this.options.corpus.docs.get(id);
      if (doc === undefined) continue;
      try {
        await cache.save(toCache(doc));
      } catch (error) {
        this.options.logger?.warn?.(`[session-finder] caching ${id} failed: ${errorText(error)}`);
      }
    }
  }
}
