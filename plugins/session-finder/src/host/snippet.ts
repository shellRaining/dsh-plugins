// Turns the index's matches into snippets the palette shows and the client can
// locate in the conversation.
import type { Snippet, SnippetSource, TextRange } from '../shared/protocol.ts';
import type { OutlineEntry, SearchField, SearchMatch } from './types.ts';

const SOURCE: Readonly<Record<Exclude<SearchField, 'title'>, SnippetSource>> = {
  'prompt': 'user', 'response': 'assistant', 'thinking': 'thinking', 'tool-call': 'tool', 'tool-result': 'tool',
};

/** Escapes in a tool call's JSON arguments, and the whitespace around line breaks. */
const JSON_UNIT = /(?:\s|\\[nrt])+|\\(?:u[0-9a-fA-F]{4}|["\\/])/g;

function decodeUnit(unit: string): string {
  if (unit.startsWith('\\u')) return String.fromCharCode(Number.parseInt(unit.slice(2), 16));
  return /^\\["\\/]$/.test(unit) ? unit.slice(1) : ' ';
}

/** Show JSON arguments the way they read, moving the highlights along. */
function readableArguments(text: string, ranges: readonly TextRange[]): { text: string; highlights: TextRange[] } {
  let out = '';
  let cursor = 0;
  // Displayed offset of every stored offset; one inside an escape maps to where its character starts.
  const offsets: number[] = [];
  const copy = (until: number): void => {
    for (; cursor < until; cursor++) {
      offsets.push(out.length);
      out += text.charAt(cursor);
    }
  };
  for (const match of text.matchAll(JSON_UNIT)) {
    copy(match.index);
    for (const _ of match[0]) offsets.push(out.length);
    out += decodeUnit(match[0]);
    cursor = match.index + match[0].length;
  }
  copy(text.length);
  offsets.push(out.length);
  const at = (offset: number): number => offsets[offset] ?? out.length;
  return {
    text: out,
    highlights: ranges.map(({ start, end }) => ({ start: at(start), end: at(end) })).filter(range => range.end > range.start),
  };
}

/** Characters Markdown rendering removes or splits text at, and the excerpt's own cut; an anchor stops before them. */
const ANCHOR_STOP = /[`*_#|[\]()<>~…]/;
const ANCHOR_MAX = 24;

function turnAt(outline: readonly OutlineEntry[], seq: number): OutlineEntry | undefined {
  return outline.findLast(entry => entry.seq <= seq);
}

/**
 * @param sessionId - Session whose log holds the match.
 * @param outline - that Session's turns.
 * @param subagent - the Session is listed under another one.
 * @returns the snippet, or null for a title match, which has no place in the conversation.
 */
export function toSnippet(sessionId: string, match: SearchMatch, outline: readonly OutlineEntry[], subagent: boolean): Snippet | null {
  if (match.field === 'title' || match.seq === null) return null;
  const { text, highlights } = match.field === 'tool-call'
    ? readableArguments(match.snippet, match.highlights)
    : { text: match.snippet, highlights: match.highlights };
  const turn = turnAt(outline, match.seq);
  // An excerpt can start in the middle of a match, which leaves a fragment no message starts with.
  const first = highlights.find(range => range.start > 1 || !text.startsWith('…')) ?? highlights[0];
  const term = first === undefined ? '' : text.slice(first.start, first.end);
  const tail = first === undefined ? '' : text.slice(first.end, first.end + ANCHOR_MAX);
  const stop = tail.search(ANCHOR_STOP);
  return {
    source: subagent ? 'subagent' : SOURCE[match.field],
    sessionId,
    seq: match.seq,
    turn: turn?.turn ?? null,
    turnPrompt: turn?.prompt ?? '',
    time: match.time,
    text,
    highlights,
    locateText: term,
    locateAnchor: term + (stop < 0 ? tail : tail.slice(0, stop)),
  };
}
