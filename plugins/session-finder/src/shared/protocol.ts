// Wire contract between the Host half and the browser half. Both sides import
// only types and constants from here; nothing here touches Node or the DOM.

export const PACKAGE_NAME = '@shellraining/dsh-session-finder';
/** Loader row id; also the settings-form entry id. */
export const ROW_ID = 'session-finder';
export const API_PREFIX = '/api/session-finder/';

export const ROUTES = {
  search: `${API_PREFIX}search`,
  preview: `${API_PREFIX}preview`,
  status: `${API_PREFIX}status`,
} as const;

/** Every text source a fragment can come from. Titles and workspace names are matched separately. */
export const FRAGMENT_SOURCES = ['first', 'user', 'assistant', 'thinking', 'tool', 'task', 'subagent'] as const;
export type FragmentSource = (typeof FRAGMENT_SOURCES)[number];

/** Where a query term matched: a fragment source, or one of the Session's short fields. */
export type MatchSource = FragmentSource | 'title' | 'workspace';

/** Half-open UTF-16 range inside a displayed string. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface Snippet {
  readonly source: FragmentSource;
  /** Session whose log holds the text: the hit itself, or one of its subagent Sessions. */
  readonly sessionId: string;
  /** Session event that carried the text. */
  readonly seq: number;
  /** Turn the event belongs to, when the log recorded one before it. */
  readonly turn: number | null;
  readonly time: number;
  /** Excerpt around the first match, with ellipses where it was cut. */
  readonly text: string;
  readonly highlights: readonly TextRange[];
  /** The query term the client looks for when it locates this snippet in the conversation. */
  readonly locateText: string;
  /**
   * The matched term followed by the plain text after it (up to the next line
   * break or Markdown mark), unique enough to tell this fragment from earlier
   * mentions of the same term in the turn.
   */
  readonly locateAnchor: string;
}

export interface SessionHit {
  readonly sessionId: string;
  readonly title: string;
  readonly titleHighlights: readonly TextRange[];
  readonly cwd: string;
  readonly workspace: string;
  readonly createdAt: number;
  readonly lastActivity: number;
  /** Fragments that contain at least one query term. */
  readonly hitCount: number;
  readonly matched: readonly MatchSource[];
  readonly snippets: readonly Snippet[];
}

export interface TimeRange {
  /** Inclusive Unix epoch milliseconds. */
  readonly from: number;
  /** Exclusive Unix epoch milliseconds. */
  readonly to: number;
  /** The query text that produced the range, as typed. */
  readonly label: string;
}

/** How the Host read the query, so the palette can show which words became filters. */
export interface QuerySummary {
  readonly terms: readonly string[];
  readonly excluded: readonly string[];
  readonly workspaces: readonly string[];
  readonly time: TimeRange | null;
}

export type IndexState = 'starting' | 'indexing' | 'ready' | 'error';

export interface IndexStatus {
  readonly state: IndexState;
  readonly indexedSessions: number;
  readonly totalSessions: number;
  readonly sources: readonly FragmentSource[];
  readonly error: string | null;
}

export interface SearchResult {
  readonly query: QuerySummary;
  readonly hits: readonly SessionHit[];
  /** Sessions that matched before the result limit. */
  readonly total: number;
  readonly elapsedMs: number;
  readonly index: IndexStatus;
}

export interface PreviewItem {
  readonly source: FragmentSource;
  readonly seq: number;
  readonly turn: number | null;
  readonly time: number;
  readonly text: string;
  readonly highlights: readonly TextRange[];
  /** The fragment the snippet came from. */
  readonly focus: boolean;
}

export interface PreviewResult {
  readonly sessionId: string;
  readonly title: string;
  readonly items: readonly PreviewItem[];
}

export type FailureCode = 'bad-request' | 'forbidden' | 'not-found' | 'internal';

export type Envelope<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: FailureCode; readonly message: string };
