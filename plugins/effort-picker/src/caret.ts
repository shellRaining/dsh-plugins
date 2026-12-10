// 选择框关闭后，让输入框的光标回到原来的位置。
// DSH 关掉 / 选择框时先对输入框调用原生 focus()，浏览器把光标放到开头；
// 随后编辑器的 focus() 运行在没有事件的异步回调里，Lexical 这时改读浏览器的光标，光标就留在了开头。
// 在 focusin 事件里先调用一次编辑器的 focus()：有事件时 Lexical 沿用自己记住的选区，并写回浏览器。

/** Lexical 在根元素上挂的编辑器引用。读不到时什么也不做。 */
interface LexicalRoot extends HTMLElement {
  __lexicalEditor?: { focus(): void } | null;
}

export function keepComposerCaret(doc: Document): () => void {
  let pressed: EventTarget | null = null;
  const down = (event: PointerEvent): void => { pressed = event.target; };
  const up = (): void => { pressed = null; };
  const focusin = (event: FocusEvent): void => {
    const root = event.target;
    if (!(root instanceof HTMLElement)) return;
    const editor = (root as LexicalRoot).__lexicalEditor;
    // 点在文字上时，光标由浏览器按点击位置放。
    if (editor == null || (pressed instanceof Node && root.contains(pressed))) return;
    editor.focus();
  };
  doc.addEventListener('pointerdown', down, true);
  doc.addEventListener('pointerup', up, true);
  doc.addEventListener('pointercancel', up, true);
  doc.addEventListener('focusin', focusin, true);
  return () => {
    doc.removeEventListener('pointerdown', down, true);
    doc.removeEventListener('pointerup', up, true);
    doc.removeEventListener('pointercancel', up, true);
    doc.removeEventListener('focusin', focusin, true);
  };
}
