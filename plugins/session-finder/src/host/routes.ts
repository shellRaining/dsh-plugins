// HTTP face of the Host half: three read-only GET resources under one prefix.
// The web server admits only authenticated peers (the default `required`
// policy), so these routes add no access control of their own.
import { ROUTES, type Envelope, type FailureCode } from '../shared/protocol.ts';
import type { WebServer } from './types.ts';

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

function json(body: Envelope<unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function resource(handle: (params: URLSearchParams) => unknown, warn: (message: string) => void) {
  return async (request: Request): Promise<Response> => {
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
