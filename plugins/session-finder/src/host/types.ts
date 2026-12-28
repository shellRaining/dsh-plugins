// The slice of DSH Host services this plugin uses, checked against the
// 0.4.0-rc.1 sources. Kept structural so the bundle imports no Harness package
// at runtime; when DSH changes one of these, adjust it here.

export interface SessionHeader {
  readonly id: string;
  readonly createdAt: number;
  readonly cwd?: string;
  readonly parentSession?: string;
  readonly origin?: 'subagent' | 'side' | 'rewind';
}

/** Session text kinds DSH's full-text index tells apart. */
export type SearchField = 'title' | 'prompt' | 'response' | 'thinking' | 'tool-call' | 'tool-result';

export interface SearchMatch {
  readonly field: SearchField;
  readonly seq: number | null;
  readonly time: number;
  /** Excerpt with whitespace runs collapsed, cut with `…`. */
  readonly snippet: string;
  readonly highlights: readonly { readonly start: number; readonly end: number }[];
}

export interface SearchHit {
  readonly sessionId: string;
  readonly title?: string;
  readonly cwd?: string;
  readonly createdAt: number;
  readonly parentSession?: string;
  readonly match: SearchMatch;
}

/** Inclusive bounds in Unix epoch milliseconds. */
export interface SearchTimeRange {
  readonly from?: number;
  readonly to?: number;
}

export interface SearchRequest {
  /** Whitespace-separated terms or quoted phrases; one text must hold all of them. */
  readonly query: string;
  readonly requireCwd?: boolean;
  readonly fields?: readonly SearchField[];
  readonly includeSessionIds?: readonly string[];
  readonly excludeSessionIds?: readonly string[];
  readonly origins?: readonly (SessionHeader['origin'] | null)[];
  readonly eventTime?: SearchTimeRange;
  readonly limit?: number;
}

export type SearchFrame =
  | { readonly type: 'matches'; readonly items: readonly SearchHit[] }
  | {
    readonly type: 'done';
    readonly hasMore: boolean;
    /** False while part of the stored history is not indexed. */
    readonly complete: boolean;
    readonly progress?: {
      readonly state: 'indexing' | 'settled' | 'failed';
      readonly counts?: { readonly indexed: number; readonly total: number };
    };
  };

/** `ctx.sessionSearch`, since DSH 0.4.0-alpha.2. */
export interface SessionSearch {
  capabilities(): { readonly enabled: boolean; readonly maxLimit: number };
  stream(request: SearchRequest, options?: {
    readonly signal?: AbortSignal;
    readonly preferContentExcerpt?: boolean;
    /** A later page or an automatic retry: the index does not look for new Sessions again. */
    readonly continuation?: boolean;
  }): AsyncIterable<SearchFrame>;
  searchSession(request: {
    readonly sessionId: string;
    readonly query: string;
    readonly fields?: readonly SearchField[];
    readonly time?: SearchTimeRange;
    readonly limit?: number;
  }, options?: { readonly signal?: AbortSignal }): Promise<{ readonly items: readonly SearchMatch[] }>;
}

export interface SessionQuery {
  /** Every stored or live Session's header; opens no log. */
  listSessions(signal?: AbortSignal): Promise<readonly { readonly header: SessionHeader }[]>;
}

/** One turn of the `turnOutline` projection, with prompt and reply cut to a line or three. */
export interface OutlineEntry {
  readonly turn: number;
  /** The turn's `turn/start` event. */
  readonly seq: number;
  readonly prompt: string;
  readonly response: string;
}

export interface ProjectionValues {
  readonly title?: string | null;
  readonly sessionListMetadata?: { readonly blank: boolean; readonly lastPromptAt: number | null };
  readonly turnOutline?: readonly OutlineEntry[];
}

export type ProjectionKey = keyof ProjectionValues;

export interface SessionProjections<Live> {
  getProjections(session: Live, keys: readonly ProjectionKey[]): { readonly values: ProjectionValues } | { readonly error: unknown };
  /** Values stored at the Session's last checkpoint; reads no log. */
  getProjectionsFromCache(
    header: SessionHeader,
    keys: readonly ProjectionKey[],
    options?: { readonly acceptLowerFormatVersion?: boolean },
  ): { readonly values: ProjectionValues } | undefined;
}

/** A Session open in this process; only handed back to the projection registry. */
export type LiveSession = { readonly id: string };

export interface Workspace {
  readonly title: string;
  readonly sessionIds: readonly string[];
  readonly defaultEnvironmentId?: string;
}

export interface WorkspaceRegistry {
  readonly archivedSessionIds: readonly string[];
  readonly environments: { mainDirectory(environmentId: string): string };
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
}

export interface HostContext {
  effect(factory: () => (() => void) | void, label?: string): void;
  get(name: 'workspaceRegistry'): WorkspaceRegistry | undefined;
  readonly sessionSearch: SessionSearch;
  readonly sessionQuery: SessionQuery;
  readonly sessionProjections: SessionProjections<LiveSession>;
  readonly sessions: { get(id: string): LiveSession | undefined };
  readonly webServer: WebServer;
  readonly logger?: Logger;
}
