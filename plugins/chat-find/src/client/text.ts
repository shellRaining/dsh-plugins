// Text matching over the rendered transcript, the way a browser's find works:
// the text nodes of one block (a paragraph, a list item, a code block) are read
// as one string, so a phrase split by bold text, a link or inline code still
// matches, while text from neighbouring blocks never joins. Case, character
// width and whitespace kind are folded on both sides, and every folded
// position maps back to its DOM offset.

/** Elements whose text is never shown as it reads in the DOM. */
const SKIPPED = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'INPUT', 'SELECT']);
/** Phrasing elements that keep their text in the surrounding block. */
const INLINE = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL',
  'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR',
]);

/** A text node's folded text and, when folding changed its length, the DOM offsets of every folded unit. */
interface Folded {
  readonly source: string;
  readonly text: string;
  readonly from: Int32Array | null;
  readonly to: Int32Array | null;
}

/** Folded text per node, reused while the node's text is unchanged. */
export type TextCache = WeakMap<Text, Folded>;

interface Piece {
  readonly node: Text;
  /** Offset of this node's folded text inside the block text. */
  readonly start: number;
  readonly folded: Folded;
}

export interface Block {
  readonly text: string;
  readonly pieces: readonly Piece[];
}

/** Fold case, compatibility forms (full-width letters, ligatures) and whitespace kinds. */
export function fold(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s/g, ' ');
}

function foldNode(source: string): Folded {
  const text = fold(source);
  if (text.length === source.length) return { source, text, from: null, to: null };
  // Some characters fold to more or fewer units (… to ..., İ to i̇): map unit by code point.
  let out = '';
  const from: number[] = [];
  const to: number[] = [];
  for (let at = 0; at < source.length;) {
    const width = (source.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;
    const piece = fold(source.slice(at, at + width));
    out += piece;
    for (let unit = 0; unit < piece.length; unit++) {
      from.push(at);
      to.push(at + width);
    }
    at += width;
  }
  return { source, text: out, from: Int32Array.from(from), to: Int32Array.from(to) };
}

function skipped(element: Element): boolean {
  // KaTeX keeps a hidden MathML copy next to the rendered formula; SVG keeps tooltips in <title>.
  return SKIPPED.has(element.tagName) || element.classList.contains('katex-mathml')
    || element.localName === 'title' || element.localName === 'desc';
}

/** Read the text under `root` as blocks. */
export function readBlocks(root: Element, cache: TextCache): Block[] {
  const blocks: Block[] = [];
  const blockOf = new Map<Element, Element>();
  const resolveBlock = (element: Element): Element => {
    const known = blockOf.get(element);
    if (known !== undefined) return known;
    const parent = element.parentElement;
    const block = element === root || !INLINE.has(element.tagName) || parent === null ? element : resolveBlock(parent);
    blockOf.set(element, block);
    return block;
  };

  let current: Element | null = null;
  let pieces: Piece[] = [];
  let parts: string[] = [];
  let length = 0;
  const flush = (): void => {
    if (pieces.length > 0) blocks.push({ text: parts.join(''), pieces });
    pieces = [];
    parts = [];
    length = 0;
    current = null;
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      const element = node as Element;
      if (skipped(element)) return NodeFilter.FILTER_REJECT;
      return element.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      flush(); // <br> ends a line
      continue;
    }
    const parent = node.parentElement;
    if (node.data === '' || parent === null) continue;
    const block = resolveBlock(parent);
    if (block !== current) {
      flush();
      current = block;
    }
    let folded = cache.get(node);
    if (folded === undefined || folded.source !== node.data) {
      folded = foldNode(node.data);
      cache.set(node, folded);
    }
    pieces.push({ node, start: length, folded });
    parts.push(folded.text);
    length += folded.text.length;
  }
  flush();
  return blocks;
}

/** Index of the last piece starting at or before `position`. */
function pieceAt(pieces: readonly Piece[], position: number): number {
  let low = 0;
  let high = pieces.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((pieces[middle]?.start ?? Infinity) <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

function toRange(block: Block, start: number, end: number): Range | null {
  const first = block.pieces[pieceAt(block.pieces, start)];
  const last = block.pieces[pieceAt(block.pieces, end - 1)];
  if (first === undefined || last === undefined) return null;
  const head = start - first.start;
  const tail = end - 1 - last.start;
  const range = document.createRange();
  range.setStart(first.node, first.folded.from?.[head] ?? head);
  range.setEnd(last.node, last.folded.to?.[tail] ?? tail + 1);
  return range;
}

/**
 * Find `query` in document order, without overlaps.
 * @param limit - stop after this many matches.
 * @returns the matches, and whether the limit cut them.
 */
export function findRanges(blocks: readonly Block[], query: string, limit: number): { ranges: Range[]; capped: boolean } {
  const needle = fold(query);
  const ranges: Range[] = [];
  if (needle.trim() === '') return { ranges, capped: false };
  for (const block of blocks) {
    for (let at = block.text.indexOf(needle); at >= 0; at = block.text.indexOf(needle, at + needle.length)) {
      if (ranges.length >= limit) return { ranges, capped: true };
      const range = toRange(block, at, at + needle.length);
      if (range !== null) ranges.push(range);
    }
  }
  return { ranges, capped: false };
}
