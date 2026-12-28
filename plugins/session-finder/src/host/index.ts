// dsh-session-finder Host half: the composition root. DSH's own full-text index
// (`ctx.sessionSearch`) finds the text; each part here does one job around it:
//   query.ts    text → parsed query       catalog.ts   titles, workspaces, turns
//   titles.ts   fuzzy/pinyin titles       fulltext.ts  one request's index reads
//   search.ts   query × index → hits      snippet.ts   index match → snippet
//   routes.ts   HTTP resources
import type { PreviewResult, SearchResult } from '../shared/protocol.ts';
import { CatalogReader, type Catalog } from './catalog.ts';
import { Config, readSettings, type HostConfig } from './config.ts';
import { FullText } from './fulltext.ts';
import { parseQuery } from './query.ts';
import { registerRoutes, RouteError } from './routes.ts';
import { preview, search } from './search.ts';
import { TitleMatcher } from './titles.ts';
import type { HostContext } from './types.ts';

export { Config };
export const name = 'session-finder';
export const inject = ['sessionSearch', 'sessionQuery', 'sessionProjections', 'sessions', 'webServer'];

const QUERY_MAX = 500;

function queryOf(params: URLSearchParams) {
  return parseQuery((params.get('q') ?? '').slice(0, QUERY_MAX), Date.now());
}

export function apply(ctx: HostContext, config: HostConfig): void {
  const reader = new CatalogReader(ctx);
  const titles = new TitleMatcher();
  let titled: Catalog | undefined;
  const outline = (sessionId: string) => reader.outline(sessionId);

  const fullText = (signal: AbortSignal, again: boolean): FullText => {
    if (!ctx.sessionSearch.capabilities().enabled) throw new RouteError('internal', 'DSH session search is not available');
    return new FullText(ctx.sessionSearch, signal, again);
  };

  const handlers = {
    async search(params: URLSearchParams, signal: AbortSignal): Promise<SearchResult> {
      const query = queryOf(params);
      const index = fullText(signal, params.has('again'));
      const catalog = await reader.read();
      if (catalog !== titled) {
        titled = catalog;
        titles.update([...catalog.entries.values()].map(entry => [entry.id, entry.title] as const));
      }
      const { hits, total, more } = await search(query, {
        catalog, titles, fullText: index, outline,
        settings: readSettings(config),
        archivedIds: new Set(ctx.get('workspaceRegistry')?.archivedSessionIds ?? []),
      });
      return { query: query.summary, hits, total, more, coverage: index.coverage() };
    },
    async preview(params: URLSearchParams, signal: AbortSignal): Promise<PreviewResult> {
      const sessionId = params.get('session') ?? '';
      if (sessionId === '') throw new RouteError('bad-request', 'session is required');
      // The search before this preview listed the Sessions; a direct call still needs the listing for the outline.
      await reader.read();
      return preview(queryOf(params), sessionId, params.has('subagent'), {
        fullText: fullText(signal, true), outline, settings: readSettings(config),
      });
    },
  };

  ctx.effect(() => registerRoutes(ctx.webServer, handlers, (message) => { ctx.logger?.warn?.(message); }), 'session-finder: routes');
}
