import type { Annotation } from './model.ts';
import type { InputActions, InputState, Occurrence, ReferenceInsert, UserTextCandidate } from './host.ts';

/** Input-trigger source name, chip serializer routing key, and user-text rule ID. */
export const CHIP_SOURCE = 'local-annotation';
const CONVERSATION_STORE_KEY = 'dsh.conversation';
const CLOSE = '\n</annotation>';
const INDENT = '  ';

/** A chip's number belongs to the draft that carries it, not to the stored annotation. */
export interface ChipKey { sessionId: string; id: string; number: number }
/** Clipboard-coordinate span of one atomic QuoteNode in `input.draft`. */
export interface QuoteSpan { readonly offset: number; readonly length: number }
/** JSON data of one sent annotation recovered from user text. */
export interface SentAnnotation { number: number; quote: string; note: string; path?: string }

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Exact clipboard expansion of host `QuoteNode.getTextContent()` (`formatQuoteText`). */
export function formatQuoteText(text: string): string {
  return text.replace(/\r\n?/gu, '\n').split('\n').map(line => `> ${line}`).join('\n');
}

function chipRef(key: ChipKey): string {
  return JSON.stringify([key.sessionId, key.id, key.number]);
}
export function parseChipRef(ref: string): ChipKey | undefined {
  try {
    const value: unknown = JSON.parse(ref);
    if (!Array.isArray(value) || value.length !== 3) return undefined;
    const [sessionId, id, number] = value as unknown[];
    if (typeof sessionId !== 'string' || !sessionId || typeof id !== 'string' || !id) return undefined;
    return typeof number === 'number' && Number.isSafeInteger(number) && number > 0 ? { sessionId, id, number } : undefined;
  } catch { return undefined; }
}
export function chipText(number: number): string { return `[批注 ${number}]`; }

/** One composer chip per annotation; its label and clipboard text are fixed at insertion. */
export function annotationChip(item: Annotation, number: number): ReferenceInsert {
  const ref = chipRef({ sessionId: item.sessionId, id: item.id, number });
  return { source: CHIP_SOURCE, ref, label: `批注 ${number}`, clipboardText: chipText(number) };
}

function chipKeys(input: InputState | undefined): ChipKey[] {
  const keys: ChipKey[] = [];
  for (const occurrence of input?.occurrences ?? []) {
    if (occurrence.source !== CHIP_SOURCE) continue;
    const key = parseChipRef(occurrence.ref);
    if (key) keys.push(key);
  }
  return keys;
}

/** This session's annotations the composer currently carries, in draft order. */
export function attachedChips(input: InputState | undefined, sessionId: string | undefined): ChipKey[] {
  const chips: ChipKey[] = [];
  for (const key of chipKeys(input)) {
    if (key.sessionId === sessionId && !chips.some(chip => chip.id === key.id)) chips.push(key);
  }
  return chips;
}

/** Numbered after the chips already in the draft, as DSH numbers its own review comments; a new draft starts at 1. */
export function nextNumber(input: InputState | undefined): number {
  return chipKeys(input).reduce((max, key) => Math.max(max, key.number), 0) + 1;
}

function validOccurrences(input: InputState): boolean {
  let cursor = 0;
  for (const occ of input.occurrences) {
    if (!Number.isSafeInteger(occ.offset) || !Number.isSafeInteger(occ.length)
      || occ.offset < cursor || occ.length < 1 || occ.offset + occ.length > input.draft.length) return false;
    if (occ.clipboardText !== undefined
      && input.draft.slice(occ.offset, occ.offset + occ.length) !== occ.clipboardText) return false;
    cursor = occ.offset + occ.length;
  }
  return true;
}

function readStoredQuotes(sessionId: string, input: InputState, actions?: InputActions): readonly QuoteSpan[] | null {
  try { actions?.persistDraft?.(); } catch { /* Best-effort flush before reading persisted snapshot. */ }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${CONVERSATION_STORE_KEY}.${sessionId}`);
    if (raw === null) return null;
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored) || !('draft' in stored)) return null;
    if (typeof stored.draft === 'string') {
      return stored.draft === input.draft && input.occurrences.length === 0 ? [] : null;
    }
    if (!isRecord(stored.draft) || stored.draft.text !== input.draft || !Array.isArray(stored.draft.references)
      || stored.draft.references.length !== input.occurrences.length) return null;
    for (let i = 0; i < input.occurrences.length; i++) {
      const ref: unknown = stored.draft.references[i];
      const occ = input.occurrences[i]!;
      if (!isRecord(ref) || ref.offset !== occ.offset || ref.length !== occ.length
        || ref.source !== occ.source || ref.ref !== occ.ref) return null;
    }
    const rawQuotes = stored.draft.quotes;
    if (rawQuotes !== undefined && !Array.isArray(rawQuotes)) return null;
    const quotes: QuoteSpan[] = [];
    for (const entry of rawQuotes ?? []) {
      if (!isRecord(entry) || typeof entry.offset !== 'number' || !Number.isSafeInteger(entry.offset) || entry.offset < 0
        || typeof entry.length !== 'number' || !Number.isSafeInteger(entry.length) || entry.length < 1
        || typeof entry.text !== 'string' || !entry.text.trim()) return null;
      const formatted = formatQuoteText(entry.text);
      if (entry.length !== formatted.length
        || input.draft.slice(entry.offset, entry.offset + entry.length) !== formatted) return null;
      quotes.push({ offset: entry.offset, length: entry.length });
    }
    let end = 0;
    for (const span of [...input.occurrences, ...quotes].sort((a, b) => a.offset - b.offset)) {
      if (span.offset < end || span.offset + span.length > input.draft.length) return null;
      end = span.offset + span.length;
    }
    return quotes;
  } catch {
    return null;
  }
}

function readDomQuotes(sessionId: string, input: InputState): readonly QuoteSpan[] | null {
  if (typeof document === 'undefined') return null;
  const editor = document.querySelector<HTMLElement>(
    `[data-conversation-session="${CSS.escape(sessionId)}"] [data-composer-input]`,
  );
  if (!editor) return null;
  if (!editor.querySelector('[data-composer-quote]')) return [];
  let clipboard = '';
  let occIndex = 0;
  const quotes: QuoteSpan[] = [];
  const walkChildren = (block: Element, parent: Node): boolean => {
    for (const node of parent.childNodes) {
      if (node instanceof Element && node.hasAttribute('data-composer-chip')) {
        const occ = input.occurrences[occIndex++];
        if (!occ || occ.offset !== clipboard.length) return false;
        clipboard += input.draft.slice(occ.offset, occ.offset + occ.length);
      } else if (node instanceof Element && node.hasAttribute('data-composer-quote')) {
        const preview = node.querySelector('[data-quote-preview-text]');
        if (!preview || preview.childElementCount > 0) return false;
        const formatted = formatQuoteText(preview.textContent ?? '');
        if (!formatted) return false;
        quotes.push({ offset: clipboard.length, length: formatted.length });
        clipboard += formatted;
      } else if (node instanceof HTMLBRElement) {
        const placeholder = block.childNodes.length === 1
          || (node === block.lastChild && node.previousSibling instanceof HTMLBRElement);
        if (!placeholder) clipboard += '\n';
      } else if (node instanceof Text) {
        clipboard += node.data;
      } else if (node instanceof Element && !walkChildren(block, node)) {
        return false;
      }
    }
    return true;
  };
  const blocks = [...editor.children];
  for (let index = 0; index < blocks.length; index++) {
    if (index > 0) clipboard += '\n';
    if (!walkChildren(blocks[index]!, blocks[index]!)) return null;
  }
  return clipboard === input.draft && occIndex === input.occurrences.length ? quotes : null;
}

/**
 * Resolve verified QuoteNode spans in `input.draft` (`clipboardText`), or null
 * when `QuoteNode` offsets cannot be proven to align with `input.occurrences`.
 */
export function resolveQuoteSpans(
  sessionId: string,
  input: InputState,
  actions?: InputActions,
): readonly QuoteSpan[] | null {
  if (!validOccurrences(input)) return null;
  const stored = readStoredQuotes(sessionId, input, actions);
  if (stored !== null) return stored;
  const dom = readDomQuotes(sessionId, input);
  if (dom !== null) return dom;
  return input.draft.includes('> ') ? null : [];
}

/**
 * Detect-coordinate span of one chip plus the plain-text space separator after it.
 * Every chip and QuoteNode is one detect character (`\uFFFC`); plain text maps 1:1.
 * Valid only in the plain phase, where no command chip leads the draft.
 */
export function chipSpan(
  input: InputState,
  target: Occurrence,
  quotes: readonly QuoteSpan[] = [],
): { start: number; end: number } | null {
  if (!input.occurrences.includes(target)) return null;
  if (target.offset < 0 || target.length < 1 || target.offset + target.length > input.draft.length) return null;
  const key = parseChipRef(target.ref);
  const expected = target.clipboardText ?? (key ? chipText(key.number) : undefined);
  if (expected === undefined || input.draft.slice(target.offset, target.offset + target.length) !== expected) return null;
  let shift = 0;
  let cursor = 0;
  const prior = [
    ...input.occurrences.filter(occ => occ !== target && occ.offset < target.offset)
      .map(occ => ({ offset: occ.offset, length: occ.length })),
    ...quotes.filter(quote => quote.offset < target.offset),
  ].sort((a, b) => a.offset - b.offset);
  for (const span of prior) {
    if (span.offset < cursor || span.length < 1 || span.offset + span.length > target.offset) return null;
    shift += span.length - 1;
    cursor = span.offset + span.length;
  }
  const start = target.offset - shift;
  if (start < 0) return null;
  const afterOffset = target.offset + target.length;
  const afterIsAtomic = input.occurrences.some(occ => occ !== target && occ.offset === afterOffset)
    || quotes.some(quote => quote.offset === afterOffset);
  const after = !afterIsAtomic ? input.draft.charAt(afterOffset) : '';
  return { start, end: start + (after === ' ' ? 2 : 1) };
}

/** First line of blocks sent by 0.1.6 and earlier; still recognized so old messages keep their chips. */
function legacyInstruction(number: number): string { return `请在回复中以「Annotation ${number}：」开头回应这条批注。`; }

/** Model form of one chip; the user-text rule below parses exactly this layout. */
export function annotationBlock(item: Annotation, number: number): string {
  const source = item.source.kind === 'file' ? `原文（文件 ${item.source.path}）：` : '原文：';
  const quote = item.text.split('\n').map(line => `> ${line}`).join('\n');
  // The blank line ends the blockquote; without it Markdown reads the note as part of the quote.
  // Continuation lines are indented, so no line inside the block can read as its close tag.
  const note = item.note.trim() ? `\n\n批注：${item.note.trim().split('\n').join(`\n${INDENT}`)}` : '';
  return `\n<annotation n="${number}">\n${source}\n${quote}${note}${CLOSE}\n`;
}

function parseBlock(body: string, number: number): SentAnnotation | undefined {
  const lines = body.split('\n');
  let index = lines[0] === legacyInstruction(number) ? 1 : 0;
  const head = /^原文(?:（文件 (.+)）)?：$/.exec(lines[index++] ?? '');
  if (!head) return undefined;
  const quote: string[] = [];
  for (; index < lines.length && lines[index]!.startsWith('>'); index++) quote.push(lines[index]!.replace(/^> ?/, ''));
  if (!quote.length) return undefined;
  const notes: string[] = [];
  if (index < lines.length) {
    if (lines[index] === '') index++;
    if (!lines[index]?.startsWith('批注：')) return undefined;
    notes.push(lines[index]!.slice(3));
    for (index++; index < lines.length; index++) {
      if (!lines[index]!.startsWith(INDENT)) return undefined;
      notes.push(lines[index]!.slice(INDENT.length));
    }
  }
  const data: SentAnnotation = { number, quote: quote.join('\n'), note: notes.join('\n') };
  if (head[1] !== undefined) data.path = head[1];
  return data;
}

/** Recognizes sent annotation blocks in user messages so the bubble renders a chip. */
export const annotationRule = {
  id: CHIP_SOURCE,
  order: 20,
  match(text: string, from: number): UserTextCandidate<SentAnnotation> | undefined {
    const heads = /<annotation n="([1-9]\d{0,6})">\n/g;
    heads.lastIndex = from;
    for (let head = heads.exec(text); head; head = heads.exec(text)) {
      const body = head.index + head[0].length;
      const close = text.indexOf(CLOSE, body);
      if (close < 0) return undefined;
      const data = parseBlock(text.slice(body, close), Number(head[1]));
      if (!data) continue;
      // The block's own surrounding newlines exist for the model; the bubble keeps the chip inline as in the composer.
      const start = head.index > from && text.charAt(head.index - 1) === '\n' ? head.index - 1 : head.index;
      const end = close + CLOSE.length + (text.charAt(close + CLOSE.length) === '\n' ? 1 : 0);
      return { id: CHIP_SOURCE, start, end, data };
    }
    return undefined;
  },
};
