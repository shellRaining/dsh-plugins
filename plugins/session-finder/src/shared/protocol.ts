// Wire contract between the Host half and the browser half. Both sides import
// only types and constants from here; nothing here touches Node or the DOM.

export const PACKAGE_NAME = '@shellraining/dsh-session-finder';
/** Loader row id; also the settings-form entry id. */
export const ROW_ID = 'session-finder';
export const API_PREFIX = '/api/session-finder/';

export const ROUTES = {
  search: `${API_PREFIX}search`,
  preview: `${API_PREFIX}preview`,
} as const;

/** Whose text a snippet shows. */
export type SnippetSource = 'user' | 'assistant' | 'thinking' | 'tool' | 'subagent';

/** Half-open UTF-16 range inside a displayed string. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface Snippet {
  readonly source: SnippetSource;
  /** Session whose log holds the text: the hit itself, or one of its subagent Sessions. */
  readonly sessionId: string;
  /** Session event that carried the text. */
  readonly seq: number;
  /** Turn the event belongs to, when the Session's outline knows it. */
  readonly turn: number | null;
  /** First line of the prompt that turn answers; empty when unknown. */
  readonly turnPrompt: string;
  readonly time: number;
  /** Excerpt around the match, with ellipses where it was cut. */
  readonly text: string;
  readonly highlights: readonly TextRange[];
  /** The matched text the client looks for when it locates this snippet in the conversation. */
  readonly locateText: string;
  /**
   * The matched text followed by the plain text after it (up to the next
   * Markdown mark), unique enough to tell this message from earlier mentions
   * of the same term in the turn.
   */
  readonly locateAnchor: string;
}

export interface SessionHit {
  readonly sessionId: string;
  readonly title: string;
  readonly titleHighlights: readonly TextRange[];
  readonly workspace: string;
  readonly createdAt: number;
  readonly lastActivity: number;
  /** The best match; null when only the title or workspace matched, or nothing was searched for. */
  readonly snippet: Snippet | null;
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

/** How much of the stored history DSH's index held when it answered. */
export interface Coverage {
  /** The index is catching up; asking again soon may find more. */
  readonly updating: boolean;
  /** Sessions indexed so far, while some are missing; null when the index did not count them. */
  readonly progress: { readonly indexed: number; readonly total: number } | null;
}

export interface SearchResult {
  readonly query: QuerySummary;
  readonly hits: readonly SessionHit[];
  /** Sessions that matched before the result limit. */
  readonly total: number;
  /** `total` is a lower bound: the index stopped before counting every match. */
  readonly more: boolean;
  readonly coverage: Coverage;
}

export interface OutlineTurn {
  readonly turn: number;
  readonly prompt: string;
  readonly response: string;
}

export interface PreviewResult {
  /** Matches inside the Session, best first; empty without query words. */
  readonly snippets: readonly Snippet[];
  /** The Session's first turns, for a Session listed without a match. */
  readonly outline: readonly OutlineTurn[];
}

export type FailureCode = 'bad-request' | 'forbidden' | 'internal';

export type Envelope<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: FailureCode; readonly message: string };
