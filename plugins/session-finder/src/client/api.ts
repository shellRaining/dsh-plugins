// HTTP access to the Host half. Route keys in protocol.ts are registered under
// absolute pathnames on the Host, while browser fetch targets stay
// document-relative (no leading slash) so reverse-proxy subpaths resolve
// against document.baseURI.
import { ROUTES, type Envelope, type PreviewResult, type SearchResult } from '../shared/protocol.ts';

export class FinderError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'FinderError';
  }
}

function relativeRoute(path: string): string {
  return path.startsWith('/') ? path.slice(1) : path;
}

async function get<T>(path: string, params: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<T> {
  const relative = relativeRoute(path);
  const query = new URLSearchParams(params).toString();
  const url = query === '' ? relative : `${relative}?${query}`;
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'same-origin', ...(signal === undefined ? {} : { signal }) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new FinderError('network', error instanceof Error ? error.message : String(error));
  }
  if (response.status === 404) throw new FinderError('unavailable', 'the session finder Host half is not running');
  let body: Envelope<T>;
  try {
    body = await response.json() as Envelope<T>;
  } catch {
    throw new FinderError('internal', `HTTP ${response.status}`);
  }
  if (!body.ok) throw new FinderError(body.code, body.message);
  return body.value;
}

export const api = {
  /** @param again - an automatic repeat while the index catches up. */
  search: (q: string, again: boolean, signal: AbortSignal) =>
    get<SearchResult>(ROUTES.search, again ? { q, again: '1' } : { q }, signal),
  /** @param subagent - `sessionId` is listed under another Session. */
  preview: (sessionId: string, subagent: boolean, q: string, signal: AbortSignal) =>
    get<PreviewResult>(ROUTES.preview, subagent ? { session: sessionId, q, subagent: '1' } : { session: sessionId, q }, signal),
};

export type FinderApi = typeof api;
