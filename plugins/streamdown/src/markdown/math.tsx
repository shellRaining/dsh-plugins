import katex from 'katex';
import type { KatexOptions } from 'katex';
import { createElement, type CSSProperties, type ReactNode, useRef } from 'react';

/**
 * TeX → React through KaTeX, ported from ui-primitives `markdown/katex`
 * (MIT, Copyright (c) 2026 DeepSeek): the same strict / `strict: 'ignore'` /
 * error-span chain, the `texParses` check the math grammar uses (0.3.0-rc.1),
 * and a DOM-identical element tree. KaTeX output is a static span/MathML/SVG
 * vocabulary with no authored HTML.
 */

/** KaTeX's parse-only entry, which its typings omit. */
interface ParsingKatex {
  /** Parse TeX source to a syntax tree, throwing KaTeX's `ParseError` for source that does not parse. */
  __parse(tex: string, options: KatexOptions): object;
}

/** The KaTeX module including that entry. */
const parsingKatex = katex as typeof katex & ParsingKatex;

function styleObject(css: string): CSSProperties {
  const style: Record<string, string> = {};
  for (const declaration of css.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon === -1) continue;
    const key = declaration.slice(0, colon).trim().replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    style[key] = declaration.slice(colon + 1).trim();
  }
  return style as CSSProperties;
}

function domToReact(node: ChildNode, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const props: Record<string, unknown> = { key };
  for (const attribute of node.attributes) {
    if (attribute.name === 'class') props['className'] = attribute.value;
    else if (attribute.name === 'style') props['style'] = styleObject(attribute.value);
    else props[attribute.name] = attribute.value;
  }
  const children = [...node.childNodes].map(domToReact);
  return children.length === 0
    ? createElement(node.localName, props)
    : createElement(node.localName, props, ...children);
}

function toReact(html: string): ReactNode[] {
  return [...new DOMParser().parseFromString(html, 'text/html').body.childNodes].map(domToReact);
}

/**
 * Whether KaTeX typesets TeX source without a parse error.
 * @param value - The TeX source.
 * @param displayMode - Display (block) versus inline rendering; some commands, such as `\tag`, parse in one only.
 * @returns `false` for source that the settled render would show as an error.
 */
export function texParses(value: string, displayMode: boolean): boolean {
  try {
    // KaTeX's parse-only entry, which skips building the typeset tree.
    parsingKatex.__parse(value, { displayMode, strict: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Strict KaTeX render, or undefined when the TeX does not parse. */
function renderStrict(value: string, displayMode: boolean): ReactNode[] | undefined {
  try {
    return toReact(katex.renderToString(value, { displayMode, throwOnError: true }));
  } catch {
    return undefined;
  }
}

/** The host's fallback arms: lenient render, then a red error span. */
function renderLenient(value: string, displayMode: boolean): ReactNode {
  try {
    return toReact(katex.renderToString(value, { displayMode, strict: 'ignore', throwOnError: false }));
  } catch (error) {
    return <span className="katex-error" style={{ color: '#cc0000' }} title={String(error)}>{value}</span>;
  }
}

/**
 * One formula. While its block is still streaming, TeX that does not parse
 * yet keeps the last formula that did (or the source before the first one),
 * so half-written commands never flash KaTeX errors; settled blocks use the
 * host's error chain unchanged. The open tail's grammar skips the KaTeX check
 * for this reason; in settled blocks the grammar only produces delimited
 * formulas that `texParses` accepts (```math fences are not checked).
 */
export function MathView({ value, display, streaming }: { value: string; display: boolean; streaming: boolean }) {
  const lastGood = useRef<{ value: string; nodes: ReactNode[] } | null>(null);
  if (lastGood.current?.value !== value) {
    const nodes = renderStrict(value, display);
    if (nodes !== undefined) lastGood.current = { value, nodes };
    else if (!streaming) return <>{renderLenient(value, display)}</>;
  }
  if (lastGood.current !== null) return <>{lastGood.current.nodes}</>;
  return display
    ? <div className="dsh-sd-math-pending">{value}</div>
    : <span className="dsh-sd-math-pending">{value}</span>;
}

/** The whole formula around a node, including the display wrapper that marks display math. */
function closestFormula(node: Node): Element | null {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest('.katex-display') ?? element?.closest('.katex') ?? null;
}

/**
 * Ported from ui-primitives `markdown/copy-tex` (MIT, DeepSeek): rewrite a copy
 * inside a rendered Markdown root so selected KaTeX formulas copy as `$…$` / `$$…$$` TeX source.
 */
export function copyKatexAsTex(event: ClipboardEvent, root: HTMLElement): void {
  const selection = root.ownerDocument.getSelection();
  if (event.defaultPrevented || event.clipboardData === null || selection === null ||
    selection.rangeCount !== 1 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0).cloneRange();
  if (!root.contains(range.commonAncestorContainer)) return;
  const startFormula = closestFormula(range.startContainer);
  if (startFormula !== null) range.setStartBefore(startFormula);
  const endFormula = closestFormula(range.endContainer);
  if (endFormula !== null) range.setEndAfter(endFormula);
  const fragment = range.cloneContents();
  const formulas = [...fragment.querySelectorAll('.katex')];
  if (formulas.length === 0) return;
  for (const formula of formulas) {
    const tex = formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex === undefined) continue;
    const delimiter = formula.closest('.katex-display') === null ? '$' : '$$';
    formula.replaceWith(`${delimiter}${tex}${delimiter}`);
  }
  const container = root.ownerDocument.createElement('div');
  container.style.cssText = 'position:fixed;top:0;left:-100000px;pointer-events:none';
  container.append(fragment);
  root.append(container);
  try {
    event.clipboardData.setData('text/plain', container.innerText);
    event.clipboardData.setData('text/html', container.innerHTML);
  } finally {
    container.remove();
  }
  event.preventDefault();
}
