// Text folding shared by indexing and query parsing. Folding never changes the
// UTF-16 length, so a match offset in folded text is also the offset in the
// original text and highlights need no mapping.

const FULLWIDTH_ASCII = /[\uFF01-\uFF5E]/g;

function foldChar(char: string): string {
  const lower = char.toLowerCase();
  return lower.length === char.length ? lower : char;
}

/**
 * Lower-case ASCII and Unicode letters and map full-width ASCII to half-width,
 * keeping the string length.
 * @param text - original text.
 * @returns folded text of the same length.
 */
export function fold(text: string): string {
  const narrowed = text.replace(FULLWIDTH_ASCII, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0));
  const lower = narrowed.toLowerCase();
  if (lower.length === narrowed.length) return lower;
  // A few letters (such as U+0130) lengthen when lower-cased; fold those one by one.
  let out = '';
  for (const char of narrowed) out += foldChar(char);
  return out;
}

/** Collapse whitespace runs to single spaces and trim; used for display excerpts. */
export function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
