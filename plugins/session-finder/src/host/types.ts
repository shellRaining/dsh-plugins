// The slice of DSH Host services this plugin uses, checked against the
// 0.2.3-alpha.2 and 0.3.0-rc.1 sources. Kept structural so the bundle imports
// no Harness package at runtime; when DSH changes one of these, adjust it here.

export interface SessionHeader {
  readonly id: string;
  readonly createdAt: number;
  readonly cwd?: string;
  readonly parentSession?: string;
  readonly isSeeded: boolean;
  /** `side` (a side conversation) exists since DSH 0.2.3-alpha.3 and `rewind` since 0.3.0-alpha.1. */
  readonly origin?: 'subagent' | 'side' | 'rewind';
}

/** One raw Session log event; `data` is read defensively by the extractor. */
export interface LogEvent {
  readonly type: string;
  readonly seq: number;
  readonly time: number;
  readonly data?: unknown;
}

export interface PersistenceSnapshot {
  readonly header: SessionHeader;
  /** Opaque change token; equal tokens from one service instance mean an unchanged log. */
  readonly revision: string;
  readonly eventCount?: number;
}

export interface SessionHandle {
  readonly header: SessionHeader;
  readonly inheritedEventCount: number;
  read(offset?: number, length?: number, options?: { readonly signal?: AbortSignal }): Promise<{ readonly events: readonly LogEvent[] }>;
  close(): Promise<void>;
}

export interface SessionPersistence {
  list(options?: { readonly signal?: AbortSignal }): Promise<readonly PersistenceSnapshot[]>;
  open(id: string, access: 'read', options?: { readonly signal?: AbortSignal }): Promise<SessionHandle>;
}

/** The live in-process Session passed with `session/event`. */
export interface LiveSession {
  readonly id: string;
  readonly header: SessionHeader;
  readonly inheritedEventCount: number;
}

export interface Workspace {
  readonly path: string;
  readonly title: string;
  readonly sessionIds: readonly string[];
}

export interface WorkspaceRegistry {
  list(): readonly Workspace[];
}

export interface PeerPrincipal {
  readonly kind?: string;
}

export interface PeerScope {
  readonly id?: string;
  readonly principal?: PeerPrincipal;
}

export interface WebServer {
  register(route: {
    readonly kind: 'exact';
    readonly path: string;
    readonly resource: (request: Request, peer?: PeerScope) => Promise<Response>;
  }): () => void;
}

export interface Logger {
  warn?(message: string): void;
  info?(message: string): void;
}

export interface HostContext {
  effect(factory: () => (() => void) | void, label?: string): void;
  on(event: 'session/event', listener: (session: LiveSession, event: LogEvent) => void): () => void;
  get(name: 'workspaceRegistry'): WorkspaceRegistry | undefined;
  readonly sessionPersistence: SessionPersistence;
  readonly webServer: WebServer;
  readonly logger?: Logger;
}
