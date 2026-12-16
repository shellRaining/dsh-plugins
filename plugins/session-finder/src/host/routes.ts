// HTTP face of the Host half: three read-only GET resources under one prefix.
// The web server admits authenticated peers (the default `required` policy),
// and these routes additionally require an `owner` principal so restricted
// guests (such as single-Session share viewers) cannot search private logs.
import { ROUTES, type Envelope, type FailureCode } from '../shared/protocol.ts';
import type { PeerScope, WebServer } from './types.ts';

export interface RouteHandlers {
  search(params: URLSearchParams): unknown;
  preview(params: URLSearchParams): unknown;
  status(): unknown;
}

export class RouteError extends Error {
  constructor(readonly code: FailureCode, message: string) {
    super(message);
  }
}

function json(body: Envelope<unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function resource(handle: (params: URLSearchParams) => unknown, warn: (message: string) => void) {
  return async (request: Request, peer?: PeerScope): Promise<Response> => {
    if (peer?.principal !== undefined && peer.principal.kind !== 'owner') {
      return json({ ok: false, code: 'forbidden', message: 'owner access required' }, 403);
    }
    try {
      const params = new URL(request.url, 'http://placeholder').searchParams;
      return json({ ok: true, value: await handle(params) });
    } catch (error) {
      if (error instanceof RouteError) return json({ ok: false, code: error.code, message: error.message });
      const message = error instanceof Error ? error.message : String(error);
      warn(`[session-finder] request failed: ${message}`);
      return json({ ok: false, code: 'internal', message });
    }
  };
}

/**
 * Register the routes.
 * @returns one disposer removing all of them.
 */
export function registerRoutes(server: WebServer, handlers: RouteHandlers, warn: (message: string) => void): () => void {
  const disposers = [
    server.register({ kind: 'exact', path: ROUTES.search, resource: resource(params => handlers.search(params), warn) }),
    server.register({ kind: 'exact', path: ROUTES.preview, resource: resource(params => handlers.preview(params), warn) }),
    server.register({ kind: 'exact', path: ROUTES.status, resource: resource(() => handlers.status(), warn) }),
  ];
  return () => { for (const dispose of disposers) dispose(); };
}
