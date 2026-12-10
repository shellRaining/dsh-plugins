// HTTP access to the Host half. Every route answers 200 with an Envelope; a
// failed envelope or a transport failure becomes a FinderError.
import { ROUTES, type Envelope, type IndexStatus, type PreviewResult, type SearchResult } from '../shared/protocol.ts';

export class FinderError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'FinderError';
  }
}

async function get<T>(path: string, params: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<T> {
  const url = `${path}?${new URLSearchParams(params).toString()}`;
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
  /** @param limit - page size; omitted uses the Host's configured maximum. */
  search: (q: string, signal: AbortSignal, limit?: number) =>
    get<SearchResult>(ROUTES.search, limit === undefined ? { q } : { q, limit: String(limit) }, signal),
  preview: (sessionId: string, rootId: string, seq: number, q: string, signal: AbortSignal) =>
    get<PreviewResult>(ROUTES.preview, { session: sessionId, root: rootId, seq: String(seq), q }, signal),
  status: (signal?: AbortSignal) => get<IndexStatus>(ROUTES.status, {}, signal),
};

export type FinderApi = typeof api;
