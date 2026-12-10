// dsh-chat-find browser half: registers the find bar (an overlay entry) and the
// keyboard command that opens it. The bar drives a Finder (finder.ts); all
// contact with the conversation markup lives in page.ts.
import { FindOverlay, type HistoryState } from './bar.tsx';
import type { ClientContext } from './host.ts';
import { dictionaries, NS } from './locale.ts';
import { findRoot } from './page.ts';
import { ValueStore, type FindState } from './store.ts';

export const name = '@shellraining/dsh-chat-find';
export const inject = ['slots', 'locale', 'shortcuts', 'sessions'];

const COMMAND_ID = 'chat-find.open';
/** Longest selection taken over as the query; a find bar searches words and short phrases. */
const SEED_LIMIT = 200;

/** Selected page text to prefill the field with, as a browser's find bar does. */
function selectedText(): string | null {
  const text = window.getSelection()?.toString().trim() ?? '';
  return text === '' || text.length > SEED_LIMIT || /[\r\n]/.test(text) ? null : text;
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

  // Desktop only: Web keeps the browser's own find, which already searches the page.
  const binding = { code: 'KeyF', modifiers: ['primary'] } as const;
  ctx.effect(() => ctx.shortcuts.register({
    id: COMMAND_ID,
    label: () => t('command'),
    aliases: ['find', 'find in page', 'find in conversation', '查找', '会话内查找', '页内查找'],
    defaults: { 'desktop:macos': binding, 'desktop:windows': binding, 'desktop:linux': binding },
    regions: ['page', 'editable'],
    modals: [],
    resolve: (context) => {
      // Desktop bindings reach commands even under a dialog; the bar belongs to the page behind it.
      if (context.modal !== null) return { status: 'blocked', reason: 'modal' };
      if (findRoot() === null) return { status: 'blocked', reason: 'no-conversation' };
      return { status: 'handled', run: () => { show(selectedText()); } };
    },
  }), 'chat-find: shortcut');
}
