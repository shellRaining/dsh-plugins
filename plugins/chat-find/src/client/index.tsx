// dsh-chat-find browser half: registers the find bar (an overlay entry) and the
// keyboard command that opens it. The bar drives a Finder (finder.ts); all
// contact with the conversation markup lives in page.ts.
import { FindOverlay, type HistoryState } from './bar.tsx';
import type { ClientContext, NormalizedBinding, ShortcutContext, ShortcutResolution } from './host.ts';
import { dictionaries, NS } from './locale.ts';
import { findRoot } from './page.ts';
import { ValueStore, type FindState } from './store.ts';

export const name = '@shellraining/dsh-chat-find';
export const inject = ['slots', 'locale', 'shortcuts', 'sessions'];

const COMMAND_ID = 'chat-find.open';
/** Longest selection taken over as the query; a find bar searches words and short phrases. */
const SEED_LIMIT = 200;
/** Right-sidebar / floating / CodeMirror containers that own their own find or keyboard gestures. */
const FOREIGN_FOCUS = '[data-sidebar-right-panel], [data-sidebar-right-session], [data-floating-pane], [data-dockkit-float], .cm-editor';

/** Selected page text to prefill the field with, as a browser's find bar does. */
function selectedText(): string | null {
  const text = window.getSelection()?.toString().trim() ?? '';
  return text === '' || text.length > SEED_LIMIT || /[\r\n]/.test(text) ? null : text;
}

function isPrimaryF(binding: NormalizedBinding | null, primary: 'meta' | 'control'): boolean {
  return binding !== null
    && binding.code === 'KeyF'
    && binding.secondCode === undefined
    && binding.modifiers.length === 1
    && binding.modifiers[0] === primary;
}

export function apply(ctx: ClientContext): void {
  for (const [language, dict] of Object.entries(dictionaries)) {
    ctx.effect(() => ctx.locale.register(NS, language, dict), `chat-find: ${language} copy`);
  }
  const t = ctx.locale.bind(NS);
  const find = new ValueStore<FindState>({ open: false, request: 0, seed: null });
  let lastQuery = '';

  const show = (seed: string | null): void => {
    find.set({ open: true, request: find.getSnapshot().request + 1, seed });
  };
  let openQueued = false;
  const open = (): void => {
    if (openQueued) return;
    openQueued = true;
    queueMicrotask(() => { openQueued = false; });
    show(selectedText());
  };
  const close = (): void => {
    const state = find.getSnapshot();
    if (state.open) find.set({ ...state, open: false, seed: null });
  };

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'chat-find',
    locale: NS,
    inject: () => ({
      hooks: { find },
      close,
      recall: () => lastQuery,
      remember: (query: string) => { lastQuery = query; },
      history: (sessionId: string): HistoryState | null => {
        const snapshot = ctx.sessions.binding(sessionId)?.session.getSnapshot();
        return snapshot === undefined ? null : { hasMore: snapshot.hasMore, loading: snapshot.loadingOlder };
      },
      loadOlder: async (sessionId: string): Promise<void> => {
        await ctx.sessions.binding(sessionId)?.session.loadOlder();
      },
    }),
  }, FindOverlay)), 'chat-find: bar');

  const resolveContext = (context: ShortcutContext): ShortcutResolution => {
    // macOS/Windows Desktop priority bypasses `regions`; guard `.xterm`, embedded frames, and right-sidebar panes explicitly.
    if (context.region !== 'page' && context.region !== 'editable') return { status: 'pass' };
    const source = context.source ?? 'window';
    if (source !== 'window' && source !== 'keyboard' && source !== 'menu') return { status: 'pass' };
    if (context.target instanceof Element && context.target.closest(FOREIGN_FOCUS) !== null) return { status: 'pass' };
    // Desktop bindings reach commands even under a dialog; the bar belongs to the page behind it.
    if (context.modal !== null) return { status: 'blocked', reason: 'modal' };
    if (findRoot() === null) return { status: 'blocked', reason: 'no-conversation' };
    return { status: 'handled', run: open };
  };

  // Desktop only: Web keeps the browser's own find, which already searches the page.
  const binding = { code: 'KeyF', modifiers: ['primary'] } as const;
  ctx.effect(() => ctx.shortcuts.register({
    id: COMMAND_ID,
    label: () => t('command'),
    aliases: ['find', 'find in page', 'find in conversation', '查找', '会话内查找', '页内查找'],
    defaults: { 'desktop:macos': binding, 'desktop:windows': binding, 'desktop:linux': binding },
    regions: ['page', 'editable'],
    modals: [],
    resolve: resolveContext,
  }), 'chat-find: shortcut');

  // The file preview's own find reserves `Primary+F` through `registerFixed`: always since DSH 0.4
  // (`codeViewer.find`), only with `newFilePreview` on in 0.3 (`documentPreview.source.find`). The registry
  // then marks the default binding of `chat-find.open` as a conflict and never runs it, so on 0.4 Desktop
  // this DOM path is the one that opens the bar.
  ctx.effect(() => ctx.shortcuts.observeFixedInput?.((input) => {
    if (input.type !== 'keydown') return;
    const { gesture, context } = input;
    const desktopAttr = document.documentElement.dataset.platform;
    const runtime = ctx.shortcuts.runtime ?? (desktopAttr === undefined ? 'web' : 'desktop');
    const platform = ctx.shortcuts.platform ?? (
      /darwin|mac|iphone|ipad/iu.test(desktopAttr ?? navigator.platform)
        ? 'macos'
        : /win/iu.test(desktopAttr ?? navigator.platform) ? 'windows' : 'linux'
    );
    const macos = platform === 'macos';
    const primary = macos ? gesture.meta && !gesture.control : gesture.control && !gesture.meta;
    if (gesture.defaultPrevented || gesture.composing || gesture.code !== 'KeyF'
      || gesture.secondCode !== undefined || !primary || gesture.alt || gesture.shift) return;

    const primaryModifier = macos ? 'meta' : 'control';
    const row = ctx.shortcuts.catalog?.getSnapshot().find(entry => entry.id === COMMAND_ID);
    if (row !== undefined) {
      // Unbound (Web default or explicit user unbind), or rebound to another shortcut.
      if (!isPrimaryF(row.binding, primaryModifier)) return;
      const loading = ctx.shortcuts.config?.getSnapshot().status === 'loading';
      if (!loading && row.issue === null && row.conflicts.length === 0) return;
    } else if (runtime !== 'desktop') {
      return;
    }

    const resolution = resolveContext(context);
    if (resolution.status !== 'handled') return;
    input.consume();
    if (!gesture.repeat) resolution.run();
  }), 'chat-find: fixed-input fallback');
}
