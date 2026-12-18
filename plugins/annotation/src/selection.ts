import { clampRangeToSource } from './anchors.ts';

export interface SelectionToolbarOptions {
  readonly nativeHandled: (selected: Range, sessionId: string) => boolean;
  readonly labels: () => { readonly label: string; readonly title: string };
}

export function installSelection(
  current: () => string | undefined,
  onRange: (selected: Range, sessionId: string) => boolean,
  options: SelectionToolbarOptions,
): { hide(): void; syncLabels(): void; dispose(): void } {
  const events = new AbortController();
  const button = document.createElement('button');
  button.type = 'button';
  const syncLabels = () => {
    const { label, title } = options.labels();
    button.textContent = label;
    button.title = title;
  };
  syncLabels();
  const toolbar = document.createElement('div');
  toolbar.dataset.localAnnotationToolbar = '';
  toolbar.hidden = true;
  toolbar.append(button);
  document.body.append(toolbar); // Bounded toolbar only; no fullscreen portal/backdrop.
  let pointerDown = false;
  let composing = false;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let range: Range | null = null;
  let sessionId: string | undefined;
  let scrollEvents: AbortController | null = null;
  const hide = () => {
    toolbar.hidden = true;
    range = null;
    sessionId = undefined;
    scrollEvents?.abort();
    scrollEvents = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const show = () => {
    frame = 0;
    if (pointerDown || composing) return;
    const selection = window.getSelection();
    const id = current();
    if (!id || !selection?.rangeCount || selection.isCollapsed) { hide(); return; }
    const selected = selection.getRangeAt(0);
    const clamped = clampRangeToSource(selected, id);
    if (!clamped || options.nativeHandled(clamped.range, id)) { hide(); return; }
    hide();
    syncLabels();
    // Measure one caret, not every rectangle of a long selection.
    const caret = document.createRange();
    if (!selection.focusNode) return;
    caret.setStart(selection.focusNode, selection.focusOffset);
    caret.collapse(true);
    let rect = caret.getBoundingClientRect();
    if (!rect.height) {
      const rects = clamped.range.getClientRects();
      const last = rects[rects.length - 1];
      if (!last?.height) return;
      rect = last;
    }
    if (rect.bottom < 40 || rect.top > window.innerHeight) return;
    range = clamped.range.cloneRange();
    sessionId = id;
    toolbar.style.left = `${Math.max(8, Math.min(window.innerWidth - 80, rect.right + 8))}px`;
    toolbar.style.top = `${Math.max(48, Math.min(window.innerHeight - 44, rect.bottom + 6))}px`;
    toolbar.hidden = false;
    // Listen only while visible. A scroll closes the toolbar; no layout read/write loop.
    scrollEvents = new AbortController();
    document.addEventListener('scroll', hide, { capture: true, passive: true, signal: scrollEvents.signal });
    window.addEventListener('resize', hide, { passive: true, signal: scrollEvents.signal });
  };
  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(show); };
  const signal = events.signal;
  document.addEventListener('pointerdown', event => {
    if (toolbar.contains(event.target as Node)) return;
    pointerDown = true;
    hide();
  }, { capture: true, signal });
  document.addEventListener('pointerup', () => { pointerDown = false; schedule(); }, { signal });
  document.addEventListener('pointercancel', () => { pointerDown = false; hide(); }, { signal });
  document.addEventListener('selectionchange', () => {
    if (pointerDown || composing || toolbar.contains(document.activeElement)) return;
    hide();
    timer = setTimeout(schedule, 120); // Keyboard selection settles once; no text reads while dragging.
  }, { signal });
  document.addEventListener('compositionstart', () => { composing = true; hide(); }, { signal });
  document.addEventListener('compositionend', () => { composing = false; }, { signal });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); }, { signal });
  window.addEventListener('blur', () => { pointerDown = false; hide(); }, { signal });
  toolbar.addEventListener('pointerdown', event => event.preventDefault(), { signal });

  button.addEventListener('click', () => {
    const activeId = sessionId;
    if (!range || !activeId || current() !== activeId || !range.startContainer.isConnected) { hide(); return; }
    const selected = range.cloneRange();
    hide();
    if (onRange(selected, activeId)) window.getSelection()?.removeAllRanges();
  }, { signal });
  return { hide, syncLabels, dispose() { hide(); events.abort(); toolbar.remove(); } };
}
