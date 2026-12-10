// Matching and ranking over the corpus. Long text matches literally (every
// query group must appear somewhere in the Session, a single fragment holding
// all of them ranks higher); titles match fuzzily through TitleMatcher.
// Weights express which clue the user is most likely to remember: the title
// and their own words first, the assistant's text after.
import type {
  FragmentSource, MatchSource, PreviewItem, PreviewResult, SessionHit, Snippet, TextRange,
} from '../shared/protocol.ts';
import type { Corpus, IndexedFragment, SessionDoc } from './corpus.ts';
import type { ParsedQuery } from './query.ts';
import { fold, squash } from './text.ts';
import type { TitleMatchKind, TitleMatcher } from './titles.ts';

const SOURCE_WEIGHT: Readonly<Record<FragmentSource, number>> = {
  first: 6, user: 5, task: 4, tool: 3, assistant: 2, subagent: 1, thinking: 0.5,
};
const TITLE_WEIGHT: Readonly<Record<TitleMatchKind, number>> = { prefix: 12, substring: 10, pinyin: 6, fuzzy: 5 };
const WORKSPACE_WEIGHT = 2;
const SNIPPETS_PER_HIT = 3;
const DAY = 86_400_000;

export interface WorkspaceInfo {
  readonly label: string;
  readonly folded: string;
}

export interface SearchContext {
  readonly corpus: Corpus;
  readonly titles: TitleMatcher;
  readonly workspaceOf: (doc: SessionDoc) => WorkspaceInfo;
  readonly sources: ReadonlySet<FragmentSource>;
  readonly limit: number;
  readonly now: number;
}

interface Candidate {
  readonly fragment: IndexedFragment;
  readonly sessionId: string;
  readonly groups: number;
  readonly weight: number;
}

/** Earlier entries win: more query groups, then heavier source, then newer. */
function better(a: Candidate, b: Candidate): boolean {
  if (a.groups !== b.groups) return a.groups > b.groups;
  if (a.weight !== b.weight) return a.weight > b.weight;
  return a.fragment.time > b.fragment.time;
}

function keepBest(list: Candidate[], candidate: Candidate): void {
  // The same text sent twice (a retried prompt, a repeated reply) shows once, from its best source.
  const twin = list.findIndex(existing => existing.fragment.text === candidate.fragment.text);
  const existing = list[twin];
  if (existing !== undefined) {
    if (!better(candidate, existing)) return;
    list.splice(twin, 1);
  }
  let index = list.findIndex(existing => better(candidate, existing));
  if (index < 0) index = list.length;
  if (index >= SNIPPETS_PER_HIT) return;
  list.splice(index, 0, candidate);
  if (list.length > SNIPPETS_PER_HIT) list.pop();
}

/** Every occurrence of every needle in a folded string, merged into ordered ranges. */
export function rangesOf(folded: string, needles: readonly string[]): TextRange[] {
  const ranges: TextRange[] = [];
  for (const needle of needles) {
    if (needle === '') continue;
    for (let at = folded.indexOf(needle); at >= 0; at = folded.indexOf(needle, at + needle.length)) {
      ranges.push({ start: at, end: at + needle.length });
    }
  }
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TextRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range.start <= last.end) merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    else merged.push(range);
  }
  return merged;
}

function isLowSurrogate(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Characters Markdown rendering removes or splits text at; an anchor stops before them. */
const ANCHOR_STOP = /[\n\r`*_#|[\]()<>~]/;
const ANCHOR_MAX = 24;

function anchorAt(text: string, start: number, length: number): string {
  const tail = text.slice(start + length, start + length + ANCHOR_MAX);
  const stop = tail.search(ANCHOR_STOP);
  return text.slice(start, start + length) + (stop < 0 ? tail : tail.slice(0, stop));
}

/**
 * Cut a display excerpt around the first needle and highlight every needle in it.
 * @param before - characters kept before the first match.
 * @param after - characters kept after it.
 */
export function excerpt(text: string, folded: string, needles: readonly string[], before: number, after: number): {
  text: string; highlights: TextRange[]; locateText: string; locateAnchor: string;
} {
  let first = -1;
  let length = 0;
  for (const needle of needles) {
    if (needle === '') continue;
    const at = folded.indexOf(needle);
    if (at >= 0 && (first < 0 || at < first)) {
      first = at;
      length = needle.length;
    }
  }
  const anchor = Math.max(first, 0);
  let start = Math.max(0, anchor - before);
  let end = Math.min(text.length, anchor + length + after);
  if (start > 0 && isLowSurrogate(text, start)) start--;
  if (end < text.length && isLowSurrogate(text, end)) end++;
  const shown = `${start > 0 ? '…' : ''}${squash(text.slice(start, end))}${end < text.length ? '…' : ''}`;
  return {
    text: shown,
    highlights: rangesOf(fold(shown), needles),
    locateText: first >= 0 ? text.slice(first, first + length) : '',
    locateAnchor: first >= 0 ? anchorAt(text, first, length) : '',
  };
}

function snippetOf(candidate: Candidate, needles: readonly string[]): Snippet {
  const { fragment } = candidate;
  const cut = excerpt(fragment.text, fragment.folded, needles, 40, 120);
  return {
    source: fragment.source,
    sessionId: candidate.sessionId,
    seq: fragment.seq,
    turn: fragment.turn,
    time: fragment.time,
    text: cut.text,
    highlights: cut.highlights,
    locateText: cut.locateText,
    locateAnchor: cut.locateAnchor,
  };
}

function hitOf(doc: SessionDoc, ctx: SearchContext, needles: readonly string[], snippets: readonly Snippet[],
  hitCount: number, matched: readonly MatchSource[]): SessionHit {
  const title = doc.state.title;
  return {
    sessionId: doc.id,
    title,
    titleHighlights: rangesOf(fold(title), needles),
    cwd: doc.cwd,
    workspace: ctx.workspaceOf(doc).label,
    createdAt: doc.createdAt,
    lastActivity: doc.lastActivity,
    hitCount,
    matched,
    snippets,
  };
}

/** The first prompt as a recognizable line when nothing else is worth showing. */
function openingSnippet(doc: SessionDoc): Snippet[] {
  const first = doc.fragments.find(fragment => fragment.source === 'first');
  if (first === undefined) return [];
  const cut = excerpt(first.text, first.folded, [], 0, 160);
  return [{ source: 'first', sessionId: doc.id, seq: first.seq, turn: first.turn, time: first.time, text: cut.text, highlights: [], locateText: '', locateAnchor: '' }];
}

/**
 * Whether the Session was active during the query's time range. Activity starts
 * at the first indexed message rather than the header time, because DSH reuses
 * a blank Session created long before its first prompt.
 */
function inTime(doc: SessionDoc, query: ParsedQuery): boolean {
  if (query.time === null) return true;
  const start = doc.fragments[0]?.time ?? doc.createdAt;
  return start < query.time.to && doc.lastActivity >= query.time.from;
}

/**
 * Rank listed Sessions for a parsed query.
 * @returns the best `ctx.limit` hits and how many Sessions matched in total.
 */
export function search(query: ParsedQuery, ctx: SearchContext): { hits: SessionHit[]; total: number } {
  const { corpus, sources } = ctx;
  const groups = query.groups;
  const needles = groups.flat();

  // Subagent Sessions add their text to the listed Session they descend from.
  const helpers = new Map<string, SessionDoc[]>();
  if (sources.has('subagent')) {
    for (const doc of corpus.docs.values()) {
      if (!doc.subagent) continue;
      const root = corpus.rootOf(doc);
      if (root === undefined) continue;
      const list = helpers.get(root.id);
      if (list === undefined) helpers.set(root.id, [doc]);
      else list.push(doc);
    }
  }

  const titleMatches = groups.map(alternatives => {
    const merged = new Map<string, number>();
    for (const alternative of alternatives) {
      for (const [id, kind] of ctx.titles.match(alternative)) {
        merged.set(id, Math.max(merged.get(id) ?? 0, TITLE_WEIGHT[kind]));
      }
    }
    return merged;
  });

  const scored: { doc: SessionDoc; score: number; snippets: Snippet[]; hitCount: number; matched: MatchSource[] }[] = [];
  for (const doc of corpus.docs.values()) {
    // Blank Sessions (no title, nothing indexed yet) stay hidden, as in the sidebar.
    if (doc.subagent || !inTime(doc, query) || (doc.state.title === '' && doc.fragments.length === 0)) continue;
    const workspace = ctx.workspaceOf(doc);
    if (query.workspaces.length > 0 && !query.workspaces.some(name => workspace.folded.includes(name))) continue;
    const docs = [doc, ...(helpers.get(doc.id) ?? [])];
    const foldedTitle = fold(doc.state.title);
    if (query.excluded.some(word => foldedTitle.includes(word)
      || docs.some(d => d.fragments.some(f => sources.has(f.source) && f.folded.includes(word))))) continue;

    if (groups.length === 0) {
      scored.push({ doc, score: doc.lastActivity, snippets: openingSnippet(doc), hitCount: 0, matched: [] });
      continue;
    }

    const best = groups.map(() => 0);
    const counts = groups.map(() => 0);
    const matched = new Set<MatchSource>();
    groups.forEach((alternatives, g) => {
      const title = titleMatches[g]?.get(doc.id) ?? 0;
      if (title > 0) matched.add('title');
      const space = alternatives.some(a => workspace.folded.includes(a)) ? WORKSPACE_WEIGHT : 0;
      if (space > 0) matched.add('workspace');
      best[g] = Math.max(title, space);
    });

    let hitCount = 0;
    let together = 0;
    const candidates: Candidate[] = [];
    for (const d of docs) {
      for (const fragment of d.fragments) {
        if (!sources.has(fragment.source)) continue;
        let hitGroups = 0;
        const weight = SOURCE_WEIGHT[fragment.source];
        for (let g = 0; g < groups.length; g++) {
          if (!(groups[g] ?? []).some(a => fragment.folded.includes(a))) continue;
          hitGroups++;
          best[g] = Math.max(best[g] ?? 0, weight);
          counts[g] = (counts[g] ?? 0) + 1;
        }
        if (hitGroups === 0) continue;
        hitCount++;
        matched.add(fragment.source);
        if (hitGroups === groups.length) together = Math.max(together, weight);
        keepBest(candidates, { fragment, sessionId: d.id, groups: hitGroups, weight });
      }
    }
    if (best.some(value => value === 0)) continue;

    let score = 0;
    best.forEach((value, g) => { score += value + Math.min(1, Math.log2(1 + (counts[g] ?? 0)) / 4); });
    if (groups.length > 1) score += together * 0.5 * (groups.length - 1);
    const ageDays = Math.max(0, ctx.now - doc.lastActivity) / DAY;
    score *= 1 + 0.25 * Math.exp(-ageDays / 14);

    const snippets = candidates.length > 0 ? candidates.map(c => snippetOf(c, needles)) : openingSnippet(doc);
    scored.push({ doc, score, snippets, hitCount, matched: [...matched] });
  }

  scored.sort((a, b) => b.score - a.score || b.doc.lastActivity - a.doc.lastActivity);
  return {
    total: scored.length,
    hits: scored.slice(0, ctx.limit).map(s => hitOf(s.doc, ctx, needles, s.snippets, s.hitCount, s.matched)),
  };
}

const PREVIEW_AROUND = 3;

/**
 * Fragments around one event, for the palette's preview pane.
 * @param doc - Session whose log holds the event.
 * @param title - title shown above the preview (the listed Session's).
 */
export function preview(doc: SessionDoc, title: string, seq: number, query: ParsedQuery,
  sources: ReadonlySet<FragmentSource>): PreviewResult {
  const needles = query.groups.flat();
  const shown = doc.fragments.filter(fragment => sources.has(fragment.source));
  let focus = shown.findIndex(fragment => fragment.seq === seq && needles.some(n => fragment.folded.includes(n)));
  if (focus < 0) focus = shown.findIndex(fragment => fragment.seq === seq);
  if (focus < 0) focus = 0;
  const items: PreviewItem[] = shown.slice(Math.max(0, focus - PREVIEW_AROUND), focus + PREVIEW_AROUND + 1).map(fragment => {
    const isFocus = fragment === shown[focus];
    const cut = isFocus
      ? excerpt(fragment.text, fragment.folded, needles, 400, 800)
      : excerpt(fragment.text, fragment.folded, [], 0, 280);
    return {
      source: fragment.source,
      seq: fragment.seq,
      turn: fragment.turn,
      time: fragment.time,
      text: cut.text,
      highlights: isFocus ? cut.highlights : rangesOf(fold(cut.text), needles),
      focus: isFocus,
    };
  });
  return { sessionId: doc.id, title, items };
}
