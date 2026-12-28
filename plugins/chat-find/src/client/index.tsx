// dsh-chat-find browser half: registers the find bar (an overlay entry) and the
// keyboard command that opens it. The bar drives a Finder (finder.ts); all
// contact with the conversation markup lives in page.ts.
import { FindOverlay, type HistoryState } from './bar.tsx';
import type { ClientContext, NormalizedBinding, ShortcutContext, ShortcutPlatform, ShortcutResolution } from './host.ts';
import { dictionaries, NS } from './locale.ts';
import { codeViewer, findRoot, MAIN_PLACE, openCodeFind, paneElement, placeOf, type Place } from './panes.ts';
import { ValueStore, type FindState } from './store.ts';

export const name = '@shellraining/dsh-chat-find';
export const inject = ['slots', 'locale', 'shortcuts', 'sessions'];

const COMMAND_ID = 'chat-find.open';
/** Longest selection taken over as the query; a find bar searches words and short phrases. */
const SEED_LIMIT = 200;
/** Text editors with their own find, such as DSH's code viewer. */
const OWN_FIND = '.cm-editor';
/** Windows of other plugins; what they show is theirs to search. */
const FOREIGN = '[data-floating-pane]';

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
  const find = new ValueStore<FindState>({ open: false, place: MAIN_PLACE, request: 0, seed: null, refused: null });
  let lastQuery = '';

  const close = (): void => {
    const state = find.getSnapshot();
    if (state.open) find.set({ ...state, open: false, seed: null });
  };
  const dismissRefused = (): void => {
    const state = find.getSnapshot();
    if (state.refused !== null) find.set({ ...state, refused: null });
  };
  // One key press can reach the command and the fixed-input path below; only the first one acts.
  let queued = false;
  const once = (run: () => void) => (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; });
    run();
  };
  const open = (place: Place): void => {
    find.set({ open: true, place, request: find.getSnapshot().request + 1, seed: selectedText(), refused: null });
  };
  const refuse = (place: Place): void => {
    find.set({ ...find.getSnapshot(), open: false, seed: null, refused: { place } });
  };

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'chat-find',
    locale: NS,
    inject: () => ({
      hooks: { find },
      close,
      dismissRefused,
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

  const platform = (): ShortcutPlatform => {
    const attribute = document.documentElement.dataset.platform ?? navigator.platform;
    return ctx.shortcuts.platform
      ?? (/darwin|mac|iphone|ipad/iu.test(attribute) ? 'macos' : /win/iu.test(attribute) ? 'windows' : 'linux');
  };

  /** @param native - the browser's own find stands behind the key and takes what this plugin leaves. */
  const resolve = (context: ShortcutContext, native: boolean): ShortcutResolution => {
    // Web pages in the browser pane and HTML previews keep their own shortcuts.
    const source = context.source ?? 'window';
    if (source !== 'window' && source !== 'keyboard' && source !== 'menu') return { status: 'pass' };
    const target = context.target ?? document.activeElement;
    if (target?.closest(OWN_FIND) != null) return { status: 'pass' };
    // While the bar has the focus, the request is about the place it already searches.
    const state = find.getSnapshot();
    const again = state.open && target?.closest('.cf-bar') != null;
    // Asking a second time asks for the browser's find; two bars at once would highlight different matches.
    if (again && native) {
      close();
      return { status: 'pass' };
    }
    const place = again ? state.place : placeOf(target);
    // macOS/Windows Desktop priority bypasses `regions`. Ctrl+F belongs to the shell in a terminal; ⌘F does not.
    if (context.region === 'terminal' && (place.kind === 'main' || platform() !== 'macos')) return { status: 'pass' };
    if (place.kind === 'main' && target?.closest(FOREIGN) != null) return { status: 'pass' };
    // Desktop bindings reach commands even under a dialog; the bar belongs to the page behind it.
    if (context.modal !== null) return { status: 'blocked', reason: 'modal' };
    if (findRoot(place) !== null) return { status: 'handled', run: once(() => { open(place); }) };
    if (place.kind === 'main') return { status: 'blocked', reason: 'no-conversation' };
    const viewer = codeViewer(place);
    if (viewer !== null) return { status: 'handled', run: once(() => { close(); openCodeFind(viewer); }) };
    // The browser's find still reaches what such a pane has drawn.
    if (native) {
      close();
      return { status: 'pass' };
    }
    return paneElement(place) === null
      ? { status: 'blocked', reason: 'no-pane' }
      : { status: 'handled', run: once(() => { refuse(place); }) };
  };

  // Desktop only: DSH admits no `Primary+<letter>` binding on the Web, so ⌘F is taken over below there.
  const binding = { code: 'KeyF', modifiers: ['primary'] } as const;
  ctx.effect(() => ctx.shortcuts.register({
    id: COMMAND_ID,
    label: () => t('command'),
    aliases: ['find in page', 'find in conversation', '会话内查找', '页内查找'],
    defaults: { 'desktop:macos': binding, 'desktop:windows': binding, 'desktop:linux': binding },
    regions: ['page', 'editable'],
    modals: [],
    resolve: context => resolve(context, false),
  }), 'chat-find: shortcut');

  // The file preview's own find reserves `Primary+F` through `registerFixed`: always since DSH 0.4
  // (`codeViewer.find`), only with `newFilePreview` on in 0.3 (`documentPreview.source.find`). The registry
  // then marks the default binding of `chat-find.open` as a conflict and never runs it, so on 0.4 Desktop
  // this DOM path is the one that opens the bar.
  //
  // On the Web the same path takes ⌘F over from the browser, until the user gives the command another
  // binding or clears it in the keyboard settings.
  ctx.effect(() => ctx.shortcuts.observeFixedInput?.((input) => {
    if (input.type !== 'keydown') return;
    const { gesture, context } = input;
    const runtime = ctx.shortcuts.runtime ?? (document.documentElement.dataset.platform === undefined ? 'web' : 'desktop');
    const macos = platform() === 'macos';
    const primary = macos ? gesture.meta && !gesture.control : gesture.control && !gesture.meta;
    if (gesture.defaultPrevented || gesture.composing || gesture.code !== 'KeyF'
      || gesture.secondCode !== undefined || !primary || gesture.alt || gesture.shift) return;

    const primaryModifier = macos ? 'meta' : 'control';
    const row = ctx.shortcuts.catalog?.getSnapshot().find(entry => entry.id === COMMAND_ID);
    const loading = ctx.shortcuts.config?.getSnapshot().status === 'loading';
    const native = runtime === 'web';
    if (native) {
      if (row === undefined || row.modified || loading) return;
      // Holding the keys down is one request; its repeats arrive in the bar it just opened.
      if (gesture.repeat && find.getSnapshot().open) {
        input.consume();
        return;
      }
    } else if (row !== undefined) {
      // Unbound by the user, or rebound to another shortcut.
      if (!isPrimaryF(row.binding, primaryModifier)) return;
      if (!loading && row.issue === null && row.conflicts.length === 0) return;
    }

    const resolution = resolve(context, native);
    if (resolution.status !== 'handled') return;
    input.consume();
    if (!gesture.repeat) resolution.run();
  }), 'chat-find: fixed-input fallback');
}
