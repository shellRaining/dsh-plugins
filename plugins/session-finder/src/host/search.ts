// Finds and orders Sessions for a parsed query. DSH's full-text index matches
// and ranks message text; this module adds what the index has no notion of:
// words spread over several messages, a|b alternatives, !exclusions,
// workspaces, pinyin and fuzzy titles, and subagent text counted toward the
// Session that started it.
import type { PreviewResult, SessionHit, Snippet, TextRange } from '../shared/protocol.ts';
import { rootOf, type Catalog, type SessionEntry } from './catalog.ts';
import type { SearchSettings } from './config.ts';
import { termsText, type FullText } from './fulltext.ts';
import type { ParsedQuery } from './query.ts';
import { toSnippet } from './snippet.ts';
import { fold } from './text.ts';
import type { TitleMatcher, TitleMatchKind } from './titles.ts';
import type { OutlineEntry, SearchField, SearchHit, SearchMatch, SearchRequest, SearchTimeRange } from './types.ts';

/** `a|b c|d` asks the index once per combination; past this many, the words are only looked up one by one. */
const MAX_COMBINATIONS = 6;
const SNIPPETS_IN_PREVIEW = 20;
const TURNS_IN_PREVIEW = 20;

/** How strongly one word ties a Session to the query, for Sessions no single message explains. */
const TITLE_WEIGHT: Readonly<Record<TitleMatchKind, number>> = { prefix: 12, substring: 10, pinyin: 6, fuzzy: 5 };
const FIELD_WEIGHT: Readonly<Record<SearchField, number>> = {
  'title': 10, 'prompt': 5, 'tool-call': 1.5, 'response': 2, 'thinking': 1, 'tool-result': 0.5,
};
const WORKSPACE_WEIGHT = 0.5;

export interface SearchContext {
  readonly catalog: Catalog;
  readonly titles: TitleMatcher;
  readonly fullText: FullText;
  readonly settings: SearchSettings;
  readonly archivedIds: ReadonlySet<string>;
  readonly outline: (sessionId: string) => readonly OutlineEntry[];
}

interface Found {
  readonly id: string;
  /** Title the index holds; DSH has no checkpoint, and so no listed title, of some old Sessions. */
  readonly title?: string | undefined;
  readonly match: SearchMatch | undefined;
  /** Session whose log holds `match`. */
  readonly from: string;
}

function rangesOf(folded: string, needles: readonly string[]): TextRange[] {
  const ranges: TextRange[] = [];
  for (const needle of needles) {
    for (let at = folded.indexOf(needle); at >= 0; at = folded.indexOf(needle, at + needle.length)) {
      ranges.push({ start: at, end: at + needle.length });
    }
  }
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TextRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last !== undefined && range.start <= last.end) merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    else merged.push(range);
  }
  return merged;
}

/** Every way to pick one alternative per group, or none when there are too many. */
function combinations(groups: ParsedQuery['groups']): string[][] {
  const count = groups.reduce((product, group) => product * group.length, 1);
  if (count > MAX_COMBINATIONS) return [];
  return groups.reduce<string[][]>((rows, group) => rows.flatMap(row => group.map(word => [...row, word])), [[]]);
}

/** Merge ranked lists by position: the best of each list first, a Session keeps its earliest place. */
function interleave(lists: readonly (readonly SearchHit[])[]): SearchHit[] {
  const merged = new Map<string, SearchHit>();
  const longest = Math.max(0, ...lists.map(list => list.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const list of lists) {
      const hit = list[rank];
      if (hit !== undefined && !merged.has(hit.sessionId)) merged.set(hit.sessionId, hit);
    }
  }
  return [...merged.values()];
}

const CJK = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+$/u;

/**
 * Complete a request with its words. The index has no postings for one- and
 * two-letter Latin words and reads every text for them. Tool calls and
 * thinking make up nine tenths of that text, where such words are mostly parts
 * of longer ones, so they are left out.
 */
function withWords(request: SearchRequest, words: readonly string[]): SearchRequest {
  const unindexed = words.every(word => [...word].length < 3) && !words.every(word => CJK.test(word));
  return {
    ...request,
    query: termsText(words),
    ...unindexed ? { fields: request.fields?.filter(field => field === 'title' || field === 'prompt' || field === 'response') ?? [] } : {},
  };
}

/** The part of a request that every index read of one query shares. */
function baseRequest(query: ParsedQuery, settings: SearchSettings): { readonly fields: readonly SearchField[]; readonly eventTime?: SearchTimeRange } {
  return {
    fields: ['title', ...settings.fields],
    ...query.time === null ? {} : { eventTime: { from: query.time.from, to: query.time.to - 1 } },
  };
}

/** Whether the Session was in use during the query's time range. */
function inTime(entry: SessionEntry, { time }: ParsedQuery): boolean {
  return time === null || (entry.createdAt < time.to && entry.lastActivity >= time.from);
}

/** Sessions the query's filters leave, before looking at its words. */
function candidates(query: ParsedQuery, ctx: SearchContext): Map<string, SessionEntry> {
  const { workspaces, groups, excluded } = query;
  const kept = new Map<string, SessionEntry>();
  for (const entry of ctx.catalog.entries.values()) {
    if (!ctx.settings.archived && ctx.archivedIds.has(entry.id)) continue;
    if (workspaces.length > 0 && !workspaces.some(name => entry.places.includes(name))) continue;
    // With words, the index applies the time filter to the messages that hold them.
    if (groups.length === 0 && !inTime(entry, query)) continue;
    const title = fold(entry.title);
    if (excluded.some(word => title.includes(word))) continue;
    kept.set(entry.id, entry);
  }
  return kept;
}

/**
 * Sessions that hold every word somewhere, in any message, title or workspace name.
 * @param words - look words up in message text; off when a single message was already searched for the only word.
 */
async function scattered(query: ParsedQuery, request: SearchRequest, pool: ReadonlyMap<string, SessionEntry>, ctx: SearchContext,
  words: boolean): Promise<Found[]> {
  // Titles and workspace names carry no time of their own, so the Session's does.
  const active = [...pool.values()].filter(entry => inTime(entry, query));
  const activeIds = new Set(active.map(entry => entry.id));
  const perGroup: Map<string, { weight: number; match: SearchMatch | undefined }>[] = [];
  // Longer words tend to be rarer; the others then only need looking up in the Sessions left.
  const shortest = (group: readonly string[]): number => Math.min(...group.map(word => word.length));
  let left: ReadonlySet<string> = new Set(pool.keys());
  for (const group of query.groups.toSorted((a, b) => shortest(b) - shortest(a))) {
    const within = left.size === pool.size ? request : { ...request, includeSessionIds: [...left] };
    const found = new Map<string, { weight: number; match: SearchMatch | undefined }>();
    const keep = (id: string, weight: number, match?: SearchMatch): void => {
      const known = found.get(id);
      if (known === undefined || weight > known.weight) found.set(id, { weight, match: match ?? known?.match });
    };
    for (const word of group) {
      if (words) {
        for (const hit of await ctx.fullText.all(withWords(within, [word]))) {
          keep(hit.sessionId, FIELD_WEIGHT[hit.match.field], hit.match);
        }
      }
      for (const [id, kind] of ctx.titles.match(word)) if (activeIds.has(id)) keep(id, TITLE_WEIGHT[kind]);
      for (const entry of active) if (entry.workspaceName.includes(word)) keep(entry.id, WORKSPACE_WEIGHT);
    }
    perGroup.push(found);
    left = new Set([...left].filter(id => found.has(id)));
    if (left.size === 0) return [];
  }
  const scored: { found: Found; score: number; time: number }[] = [];
  for (const id of left) {
    const parts = perGroup.flatMap(found => found.get(id) ?? []);
    const best = parts.filter(part => part.match !== undefined && part.match.field !== 'title').sort((a, b) => b.weight - a.weight)[0];
    scored.push({
      found: { id, match: best?.match, from: id },
      score: parts.reduce((sum, part) => sum + part.weight, 0),
      time: pool.get(id)?.lastActivity ?? 0,
    });
  }
  return scored.sort((a, b) => b.score - a.score || b.time - a.time).map(item => item.found);
}

/**
 * Search listed Sessions.
 * @returns up to `maxResults` hits, how many Sessions matched, and whether there may be more.
 */
export async function search(query: ParsedQuery, ctx: SearchContext): Promise<{ hits: SessionHit[]; total: number; more: boolean }> {
  const { catalog, fullText, settings } = ctx;
  const pool = candidates(query, ctx);
  const base = baseRequest(query, settings);
  const listed = { origins: [null, 'rewind'], requireCwd: true } as const;
  for (const word of query.excluded) {
    // An excluded word rules a Session out wherever it stands, also outside the time range.
    for (const hit of await fullText.all(withWords({ ...listed, fields: base.fields, query: '' }, [word]))) pool.delete(hit.sessionId);
  }
  const request: SearchRequest = {
    ...base, ...listed, query: '',
    ...pool.size === catalog.entries.size ? {} : { includeSessionIds: [...pool.keys()] },
  };

  const results = new Map<string, Found>();
  const add = (found: Found): void => { if (!results.has(found.id)) results.set(found.id, found); };
  let more = false;
  if (query.groups.length === 0) {
    for (const { id } of [...pool.values()].sort((a, b) => b.lastActivity - a.lastActivity)) add({ id, match: undefined, from: id });
  } else {
    const picks = combinations(query.groups);
    const lists: SearchHit[][] = [];
    for (const words of picks) {
      const page = await fullText.best(withWords(request, words));
      lists.push(page.hits);
      more ||= page.more;
    }
    const ranked = interleave(lists).map((hit): Found => ({
      id: hit.sessionId, title: hit.title, match: hit.match, from: hit.sessionId,
    }));
    // The title is the clue people remember best, so Sessions named after the query lead.
    const named = (found: Found): boolean => {
      const title = fold(catalog.entries.get(found.id)?.title || found.title || '');
      return query.groups.every(group => group.some(word => title.includes(word)));
    };
    for (const found of ranked) if (named(found)) add(found);
    for (const found of ranked) add(found);

    if (settings.subagents) {
      for (const words of picks) {
        const page = await fullText.best(withWords({ ...base, query: '', origins: ['subagent', 'side'] }, words));
        for (const hit of page.hits) {
          const root = rootOf(catalog, hit.sessionId);
          if (root !== undefined && pool.has(root) && hit.match.field !== 'title') add({ id: root, match: hit.match, from: hit.sessionId });
        }
      }
    }
    if (!more) for (const found of await scattered(query, request, pool, ctx, query.groups.length > 1 || picks.length === 0)) add(found);
  }

  const needles = query.groups.flat();
  const page = [...results.values()].slice(0, settings.maxResults);
  const hits = page.flatMap(({ id, title: indexed, match, from }): SessionHit[] => {
    // A Session created since the last listing is in the index but not in the catalog yet; the next search shows it.
    const entry = catalog.entries.get(id);
    if (entry === undefined) return [];
    const title = entry.title || indexed || '';
    return [{
      sessionId: id,
      title,
      titleHighlights: rangesOf(fold(title), needles),
      workspace: entry.workspace,
      createdAt: entry.createdAt,
      lastActivity: entry.lastActivity,
      snippet: match === undefined ? null : toSnippet(from, match, ctx.outline(from), from !== id),
    }];
  });
  return { hits, total: results.size, more };
}

/**
 * Matches inside one Session, or its first turns when the query has no words.
 * @param sessionId - Session whose log is searched.
 * @param subagent - it is listed under another Session.
 */
export async function preview(query: ParsedQuery, sessionId: string, subagent: boolean,
  ctx: Pick<SearchContext, 'fullText' | 'settings' | 'outline'>): Promise<PreviewResult> {
  const outline = ctx.outline(sessionId);
  if (query.groups.length > 0) {
    const { settings, fullText } = ctx;
    const request = { ...baseRequest(query, settings), fields: settings.fields };
    const snippets = new Map<string, Snippet>();
    const read = async (words: readonly string[], limit: number): Promise<void> => {
      for (const match of await fullText.within(sessionId, { ...request, query: termsText(words) }, limit)) {
        const snippet = toSnippet(sessionId, match, outline, subagent);
        const key = `${match.seq}:${match.field}`;
        if (snippet !== null && !snippets.has(key)) snippets.set(key, snippet);
      }
    };
    for (const words of combinations(query.groups)) await read(words, SNIPPETS_IN_PREVIEW);
    if (snippets.size === 0) {
      const words = query.groups.flat();
      for (const word of words) await read([word], Math.ceil(SNIPPETS_IN_PREVIEW / words.length));
    }
    if (snippets.size > 0) return { snippets: [...snippets.values()].slice(0, SNIPPETS_IN_PREVIEW), outline: [] };
  }
  return { snippets: [], outline: outline.slice(0, TURNS_IN_PREVIEW).map(({ turn, prompt, response }) => ({ turn, prompt, response })) };
}
