import { marked, type Token } from 'marked';
import remend, { type RemendOptions } from 'remend';

import type { BlockInfo } from './useStreamQueue.ts';

/**
 * Fork: where a construct that opens at `offset` of `source` ends, when it must
 * stay in one block although marked would cut it at a blank line or at a line
 * that starts another block, as display math may; undefined where none opens.
 */
export type BlockEnd = (source: string, offset: number) => number | undefined;

export interface LexedBlocks {
  blocks: BlockInfo[];
  /** End of the raw prefix that can no longer grow, in UTF-16 code units. */
  completeEnd: number;
  processed: string;
}

// Block types that marked can never extend once a blank line follows them
// (a list can — "- a\n\n" + "- b" merges back into one list, and so can
// indented code). Tokens up to such a boundary are frozen and re-used; only
// the text after it is re-mended and re-lexed on every reveal commit, so
// per-commit cost tracks the open tail instead of the whole document.
const FROZEN_TYPES = new Set(['blockquote', 'code', 'heading', 'hr', 'paragraph', 'table']);

const isFrozenBoundary = (token: Token, next: Token | undefined): boolean =>
  next?.type === 'space' &&
  FROZEN_TYPES.has(token.type) &&
  !(token.type === 'code' && token.codeBlockStyle === 'indented');

const toBlocks = (tokens: Token[], startOffset: number): BlockInfo[] => {
  let offset = startOffset;
  return tokens.map((token) => {
    const block = { content: token.raw, startOffset: offset };
    offset += token.raw.length;
    return block;
  });
};

/** Fork: join the tokens a `blockEnd` span covers into one paragraph-like token. */
const joinSpans = (tokens: Token[], source: string, blockEnd: BlockEnd | undefined): Token[] => {
  if (blockEnd === undefined) return tokens;
  const joined: Token[] = [];
  let offset = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) break;
    let end = offset + token.raw.length;
    const spanEnd = token.type === 'space' ? undefined : blockEnd(source, offset);
    if (spanEnd === undefined || spanEnd <= end) {
      joined.push(token);
    } else {
      let raw = token.raw;
      for (let next = tokens[i + 1]; next !== undefined && end < spanEnd; next = tokens[i + 1]) {
        raw += next.raw;
        end += next.raw.length;
        i++;
      }
      joined.push({ type: 'paragraph', raw, text: raw, tokens: [] });
    }
    offset = end;
  }
  return joined;
};

export const createBlockLexer = (remendOptions?: RemendOptions, blockEnd?: BlockEnd) => {
  let frozenRaw = '';
  let frozenBlocks: BlockInfo[] = [];

  const freezePrefix = (rawTail: string, processedTail: string, tailTokens: Token[]) => {
    let divergeAt = 0;
    const max = Math.min(rawTail.length, processedTail.length);
    while (
      divergeAt < max &&
      rawTail.charCodeAt(divergeAt) === processedTail.charCodeAt(divergeAt)
    ) {
      divergeAt++;
    }

    let cutEnd = 0;
    let frozenCount = 0;
    let offset = 0;
    for (let i = 0; i < tailTokens.length - 1; i++) {
      const token = tailTokens[i];
      if (token === undefined) break;
      offset += token.raw.length;
      if (offset > divergeAt) break;
      if (isFrozenBoundary(token, tailTokens[i + 1])) {
        cutEnd = offset;
        frozenCount = i + 1;
      }
    }
    if (frozenCount === 0) return;

    frozenBlocks = frozenBlocks.concat(
      toBlocks(tailTokens.slice(0, frozenCount), frozenRaw.length),
    );
    frozenRaw += processedTail.slice(0, cutEnd);
  };

  return (content: string, streaming = true): LexedBlocks => {
    if (!streaming) {
      // Final syntax comes from the original source, never remend's synthetic
      // closing delimiters. Source-offset keys survive wherever grammar permits.
      return { blocks: toBlocks(joinSpans(marked.lexer(content), content, blockEnd), 0), completeEnd: content.length, processed: content };
    }
    if (!content.startsWith(frozenRaw)) {
      frozenRaw = '';
      frozenBlocks = [];
    }

    const rawTail = content.slice(frozenRaw.length);
    const processedTail = remend(rawTail, remendOptions);
    const tailTokens = joinSpans(marked.lexer(processedTail), processedTail, blockEnd);
    const tailBlocks = toBlocks(tailTokens, frozenRaw.length);
    const result = {
      blocks: frozenBlocks.concat(tailBlocks),
      completeEnd: 0,
      processed: frozenRaw + processedTail,
    };

    freezePrefix(rawTail, processedTail, tailTokens);
    result.completeEnd = frozenRaw.length;
    const separator = result.blocks.find((block) => block.startOffset === frozenRaw.length);
    if (frozenRaw && separator && !separator.content.trim()) {
      result.completeEnd += separator.content.length;
    }

    return result;
  };
};
