// dsh-session-finder Host half: the composition root. It wires the parts and
// owns their lifetimes; each part does one job:
//   extract.ts  events → fragments        corpus.ts   in-memory documents
//   indexer.ts  logs → corpus (+cache)    cache.ts    derived files on disk
//   query.ts    text → parsed query       titles.ts   fuzzy/pinyin titles
//   search.ts   corpus × query → hits     routes.ts   HTTP resources
import { basename } from 'node:path';
import type { IndexStatus, PreviewResult, SearchResult } from '../shared/protocol.ts';
import { SessionCache } from './cache.ts';
import { Config, enabledSources, maxResults, type HostConfig } from './config.ts';
import { Corpus, type SessionDoc } from './corpus.ts';
import { Indexer } from './indexer.ts';
import { parseQuery } from './query.ts';
import { registerRoutes, RouteError } from './routes.ts';
import { preview, search, type WorkspaceInfo } from './search.ts';
import { fold } from './text.ts';
import { TitleMatcher } from './titles.ts';
import type { HostContext } from './types.ts';

export { Config };
export const name = 'session-finder';
export const inject = ['sessionPersistence', 'webServer'];

const QUERY_MAX = 500;
/** Upper bound for a caller-chosen page size (the palette over-fetches when it hides archived Sessions). */
const LIMIT_MAX = 500;

function limitParam(params: URLSearchParams, fallback: number): number {
  const value = Number(params.get('limit'));
  return Number.isInteger(value) && value >= 1 ? Math.min(value, LIMIT_MAX) : fallback;
}

export function apply(ctx: HostContext, config: HostConfig): void {
  const warn = (message: string): void => { ctx.logger?.warn?.(message); };
  const corpus = new Corpus();
  const titles = new TitleMatcher();
  const indexer = new Indexer({
    corpus,
    persistence: ctx.sessionPersistence,
    cache: config.cacheDir === undefined || config.cacheDir === '' ? undefined : new SessionCache(config.cacheDir),
    sources: () => enabledSources(config),
    logger: ctx.logger,
  });

  /** Session id → workspace label and directories, rebuilt per request from the registry (a cheap in-memory projection). */
  const workspaceResolver = (): ((doc: SessionDoc) => WorkspaceInfo) => {
    const byId = new Map<string, { readonly title: string; readonly directory: string }>();
    const registry = ctx.get('workspaceRegistry');
    for (const workspace of registry?.list() ?? []) {
      const directory = workspace.defaultEnvironmentId === undefined
        ? '' : registry?.environments?.mainDirectory(workspace.defaultEnvironmentId) ?? '';
      for (const id of workspace.sessionIds) byId.set(id, { title: workspace.title, directory });
    }
    return doc => {
      const workspace = byId.get(doc.id);
      const label = workspace?.title ?? (basename(doc.cwd) || doc.cwd);
      return { label, folded: fold(`${label}\n${doc.cwd}\n${workspace?.directory ?? ''}`) };
    };
  };

  const prepare = (): void => {
    indexer.refreshSources();
    titles.update(corpus.titleVersion, [...corpus.docs.values()]
      .filter(doc => !doc.subagent)
      .map(doc => [doc.id, doc.state.title] as const));
  };

  const handlers = {
    search(params: URLSearchParams): SearchResult {
      const started = performance.now();
      const text = (params.get('q') ?? '').slice(0, QUERY_MAX);
      prepare();
      const query = parseQuery(text, Date.now());
      const { hits, total } = search(query, {
        corpus,
        titles,
        workspaceOf: workspaceResolver(),
        sources: new Set(enabledSources(config)),
        limit: limitParam(params, maxResults(config)),
        now: Date.now(),
      });
      return { query: query.summary, hits, total, elapsedMs: Math.round(performance.now() - started), index: indexer.status() };
    },
    preview(params: URLSearchParams): PreviewResult {
      const sessionId = params.get('session') ?? '';
      const rootId = params.get('root') ?? sessionId;
      const seq = Number(params.get('seq'));
      if (sessionId === '' || !Number.isInteger(seq)) throw new RouteError('bad-request', 'session and seq are required');
      const doc = corpus.docs.get(sessionId);
      if (doc === undefined) throw new RouteError('not-found', `session ${sessionId} is not indexed`);
      const title = corpus.docs.get(rootId)?.state.title ?? doc.state.title;
      const query = parseQuery((params.get('q') ?? '').slice(0, QUERY_MAX), Date.now());
      return preview(doc, title, seq, query, new Set(enabledSources(config)));
    },
    status(): IndexStatus {
      indexer.refreshSources();
      return indexer.status();
    },
  };

  ctx.effect(() => registerRoutes(ctx.webServer, handlers, warn), 'session-finder: routes');
  ctx.effect(() => ctx.on('session/event', (session, event) => { indexer.live(session, event); }), 'session-finder: live events');
  ctx.effect(() => {
    void indexer.sync();
    const timer = setInterval(() => { void indexer.sync(); }, config.rescanSeconds * 1000);
    return () => {
      clearInterval(timer);
      void indexer.dispose();
    };
  }, 'session-finder: indexer');
}
