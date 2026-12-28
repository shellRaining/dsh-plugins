import { FILE_URL, MAX_TEXT, type Annotation, type Source } from './model.ts';

export const MESSAGE = '[data-chat-flow-kind="assistant-step"][data-chat-anchor-key]';
export const FILE_TEXT = '[data-document-markdown], [data-textpreview-plain], [data-code-preview] [data-code-block-content]';
const EXCLUDED = 'input,textarea,select,[contenteditable="true"],[hidden],[aria-hidden="true"]:not(.katex-html),.sr-only,.dsh-sd-visually-hidden,[data-variant="think"],[data-text-interaction-exclude],.katex-mathml,[data-document-frontmatter],.cm-editor,[data-code-block-banner],[data-turn-process-hidden="true"],[data-local-annotation-panel],[data-local-annotation-card],[data-local-annotation-toolbar],[data-local-annotation-markers],[data-local-annotation-status]';
const TEXT_BLOCK = 'p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,code';
const BLOCK = `${TEXT_BLOCK},div,section,article,pre,ul,ol,table,figure`;
const MAX_SOURCE_TEXT = 2_000_000;
const MAX_NODES = 50_000;

export interface SourceRoot { root: HTMLElement; source: Source }
interface Segment { node: Text; start: number; end: number }
interface TextIndex { text: string; segments: Segment[]; compact?: CompactText }
/** Text without whitespace, with the original offset of every kept character. */
interface CompactText { text: string; offsets: number[] }

export function sourceKey(source: Source): string {
  return source.kind === 'message' ? `message:${source.key}` : `file:${source.url}`;
}

/**
 * UI chrome never enters a quote. A button whose nearest block is running text,
 * such as a Markdown file link or file mention, is content; other buttons are chrome.
 */
function excluded(element: Element): boolean {
  if (element.closest(EXCLUDED)) return true;
  const button = element.closest('button');
  return button !== null && button.parentElement?.closest(BLOCK)?.matches(TEXT_BLOCK) !== true;
}

export function sourceOf(node: Node, sessionId: string): SourceRoot | null {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || excluded(element)) return null;
  if (element.closest('[data-code-preview]') && !element.closest('[data-code-preview] [data-code-block-content]')) return null;
  const file = element.closest<HTMLElement>(FILE_TEXT);
  if (file) {
    if (file.querySelector('.cm-editor')) return null;
    const preview = file.closest('[data-textpreview-state="text"][data-textpreview-url]');
    const url = preview?.getAttribute('data-textpreview-url') ?? '';
    const match = FILE_URL.exec(url);
    if (!match?.[1] || !match[2] || /[\u0000-\u001f]/.test(url)) return null;
    try {
      if (decodeURIComponent(match[1]) !== sessionId) return null;
      const path = match[2].split('/').map(decodeURIComponent).join('/');
      if (/[\u0000-\u001f\u007f]/.test(path)) return null;
      return { root: file, source: { kind: 'file', url, path } };
    } catch { return null; }
  }
  const root = element.closest<HTMLElement>(MESSAGE);
  if (!root || root.dataset.chatGroupPart === 'reasoning' || excluded(root)) return null;
  if (root.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') !== sessionId) return null;
  return { root, source: { kind: 'message', key: root.dataset.chatAnchorKey! } };
}

/**
 * Mounted roots by source key. One document query serves every source: kept annotations
 * accumulate, and most of their messages may be off the page.
 */
export function findRoots(sources: readonly Source[], sessionId: string): Map<string, HTMLElement> {
  const wanted = new Set(sources.map(sourceKey));
  const roots = new Map<string, HTMLElement>();
  if (!wanted.size) return roots;
  for (const element of document.querySelectorAll<HTMLElement>(`${MESSAGE}, [data-textpreview-url] :is(${FILE_TEXT})`)) {
    const message = element.dataset.chatAnchorKey;
    if (message !== undefined && !wanted.has(sourceKey({ kind: 'message', key: message }))) continue;
    const found = sourceOf(element, sessionId);
    if (!found) continue;
    const key = sourceKey(found.source);
    if (wanted.has(key) && !roots.has(key)) roots.set(key, found.root);
  }
  return roots;
}

export function findRoot(source: Source, sessionId: string): HTMLElement | null {
  return findRoots([source], sessionId).get(sourceKey(source)) ?? null;
}

function indexText(root: HTMLElement): TextIndex | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement && excluded(node.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const segments: Segment[] = [];
  const parts: string[] = [];
  let length = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) continue;
    if (segments.length >= MAX_NODES || length + node.length > MAX_SOURCE_TEXT) return null;
    segments.push({ node, start: length, end: length + node.length });
    parts.push(node.data);
    length += node.length;
  }
  return { text: parts.join(''), segments };
}

function offsetAt(index: TextIndex, node: Node, offset: number): number {
  const point = document.createRange();
  point.setStart(node, offset);
  point.collapse(true);
  for (const segment of index.segments) {
    if (segment.node === node) return segment.start + offset;
    if (point.comparePoint(segment.node, 0) >= 0) return segment.start;
  }
  return index.text.length;
}

function rangeAt(index: TextIndex, start: number, end: number): Range | null {
  const first = index.segments.find(s => s.start <= start && s.end > start);
  const last = index.segments.find(s => s.start < end && s.end >= end);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range;
}

const HIDDEN = '[data-text-interaction-exclude], [hidden], [inert], [aria-hidden="true"], .sr-only';

/** The same rules DSH's own selection bar applies: hidden content and `user-select: none` never end up in a selection. */
function selectable(element: Element): boolean {
  if (element.closest(HIDDEN) || getComputedStyle(element).visibility === 'hidden') return false;
  let userSelect = 'auto';
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none') return false;
    if (userSelect === 'auto') userSelect = style.userSelect;
  }
  return userSelect !== 'none';
}

/** Whether `tail`, which starts at the end of `root`, holds text the user can select. */
function hasSelectableText(tail: Range, root: HTMLElement): boolean {
  const walker = document.createTreeWalker(tail.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  let last: Node = root;
  while (last.lastChild) last = last.lastChild;
  walker.currentNode = last;
  for (let node = walker.nextNode(); node && tail.comparePoint(node, 0) <= 0; node = walker.nextNode()) {
    const text = (node as Text).data.slice(0, node === tail.endContainer ? tail.endOffset : undefined);
    if (text.trim() && node.parentElement && selectable(node.parentElement)) return true;
  }
  return false;
}

/**
 * Clamp a selection that ends past its source with nothing more to select there, such as
 * triple-clicking the last paragraph of a message: the range then runs over the action row below it.
 */
export function clampRangeToSource(range: Range, sessionId: string): { range: Range; source: SourceRoot } | null {
  const start = sourceOf(range.startContainer, sessionId);
  if (!start) return null;
  let effective = range;
  if (!start.root.contains(range.endContainer)) {
    const tail = range.cloneRange();
    tail.setStart(start.root, start.root.childNodes.length);
    if (tail.toString().trim() !== '' && hasSelectableText(tail, start.root)) return null;
    const clamped = range.cloneRange();
    clamped.setEnd(start.root, start.root.childNodes.length);
    if (clamped.collapsed) return null;
    effective = clamped;
  }
  const end = sourceOf(effective.endContainer, sessionId);
  if (!end || end.root !== start.root) return null;
  return { range: effective, source: start };
}

export function capture(range: Range, sessionId: string): Annotation | null {
  const clamped = clampRangeToSource(range, sessionId);
  if (!clamped) return null;
  const { range: effective, source: startRoot } = clamped;
  const index = indexText(startRoot.root);
  if (!index) throw new Error('这段正文过大，请在较短的消息或文件预览中批注。');
  const start = offsetAt(index, effective.startContainer, effective.startOffset);
  const end = offsetAt(index, effective.endContainer, effective.endOffset);
  if (end <= start || end - start > MAX_TEXT) throw new Error(`每条引文最多 ${MAX_TEXT} 个字符。`);
  // The quote is the indexed text, so chrome inside the selection (code block banners) stays out of it.
  const text = index.text.slice(start, end);
  if (!text.trim()) return null;
  const now = Date.now();
  return {
    id: crypto.randomUUID(), sessionId, text, note: '', source: startRoot.source, start, end,
    before: index.text.slice(Math.max(0, start - 32), start), after: index.text.slice(end, end + 32),
    createdAt: now, updatedAt: now,
  };
}

function compactText(text: string): CompactText {
  const kept: string[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (/\s/.test(char)) continue;
    kept.push(char);
    offsets.push(i);
  }
  return { text: kept.join(''), offsets };
}

// No global fuzzy search: an unmounted or ambiguous source stays unresolved.
export class Anchors {
  private indices = new WeakMap<HTMLElement, TextIndex | null>();
  invalidate(root: HTMLElement): void { this.indices.delete(root); }
  clear(): void { this.indices = new WeakMap(); }
  resolve(item: Annotation, root: HTMLElement): Range | null {
    let index = this.indices.get(root);
    if (index === undefined) { index = indexText(root); this.indices.set(root, index); }
    if (!index) return null;
    if (index.text.slice(item.start, item.end) === item.text) return rangeAt(index, item.start, item.end);
    // Renderers differ in the whitespace between blocks: a reply annotated while dsh-streamdown shows it
    // is rendered by the host after a reload, with a newline between paragraphs. Compare without whitespace.
    const { text, offsets } = index.compact ??= compactText(index.text);
    const [quote, before, after] = [item.text, item.before, item.after].map(part => compactText(part).text) as [string, string, string];
    if (!quote) return null;
    let found = -1;
    for (let pos = text.indexOf(quote); pos >= 0; pos = text.indexOf(quote, pos + 1)) {
      if (!text.endsWith(before, pos) || !text.startsWith(after, pos + quote.length)) continue;
      if (found >= 0) return null;
      found = pos;
    }
    if (found < 0) return null;
    return rangeAt(index, offsets[found]!, offsets[found + quote.length - 1]! + 1);
  }
}
