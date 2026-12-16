// dsh-session-finder browser half: registers the palette (an overlay entry and
// a keyboard command) and the configuration page. Everything that talks to the
// Host goes through api.ts; everything that touches the transcript DOM lives
// in locate.ts.
import { PACKAGE_NAME, ROW_ID, type SessionHit, type Snippet } from '../shared/protocol.ts';
import { api } from './api.ts';
import type { ClientContext, SyncedConfig } from './host.ts';
import { dictionaries, NS } from './locale.ts';
import { locateInChat } from './locate.ts';
import { Palette } from './palette.tsx';
import { SettingsPage, settingsController } from './settings.tsx';
import { ValueStore, type FinderState } from './store.ts';

export const name = PACKAGE_NAME;
export const inject = ['slots', 'locale', 'workspaces', 'uiWorkspace', 'sessions', 'shortcuts', 'configForms'];

const COMMAND_ID = 'session-finder.open';

export function apply(ctx: ClientContext, config: SyncedConfig = {}): void {
  for (const [language, dict] of Object.entries(dictionaries)) {
    ctx.effect(() => ctx.locale.register(NS, language, dict), `session-finder: ${language} copy`);
  }
  const t = ctx.locale.bind(NS);
  const finder = new ValueStore<FinderState>({ open: false, session: 0 });
  let locating: AbortController | undefined;

  const show = (): void => {
    locating?.abort();
    finder.set({ open: true, session: finder.getSnapshot().session + 1 });
  };
  const close = (): void => {
    if (finder.getSnapshot().open) finder.set({ ...finder.getSnapshot(), open: false });
  };
  const toggle = (): void => { if (finder.getSnapshot().open) close(); else show(); };

  const open = (hit: SessionHit, snippet: Snippet | undefined, archived: boolean): void => {
    close();
    const go = (): void => {
      locating?.abort();
      ctx.uiWorkspace.openSession(hit.sessionId);
      // A subagent snippet lives in another Session's transcript; only the root opens.
      // Empty locateText means an opening-prompt placeholder (recents or title-only match), not a transcript hit.
      if (snippet !== undefined && snippet.sessionId === hit.sessionId && snippet.locateText !== '') {
        locating = new AbortController();
        locateInChat(hit.sessionId, snippet, locating.signal, ctx.sessions);
      }
    };
    if (!archived) {
      go();
      return;
    }
    // The main view drops archived Sessions, so opening one means unarchiving it first.
    ctx.uiWorkspace.unarchiveSession(hit.sessionId).then(go, (reason: unknown) => {
      console.warn(t('error.unarchive', { message: reason instanceof Error ? reason.message : String(reason) }));
    });
  };

  // Read when clicked: the Plugins page provides navigation only while it is composed.
  const openSettings = (): void => {
    const navigation = ctx.get('pluginNavigation');
    if (navigation === undefined) return;
    close();
    navigation.openBundle(PACKAGE_NAME);
  };

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'session-finder',
    locale: NS,
    inject: () => ({
      hooks: { finder },
      api,
      close,
      open,
      openSettings,
      includeArchived: () => config.includeArchived?.get() !== false,
      maxResults: () => config.maxResults?.get() ?? 30,
      language: () => document.documentElement.lang || navigator.language,
    }),
  }, Palette)), 'session-finder: palette');

  const binding = { code: 'KeyK', modifiers: ['primary', 'shift'] } as const;
  ctx.effect(() => ctx.shortcuts.register({
    id: COMMAND_ID,
    label: () => t('command'),
    aliases: ['search sessions', 'find session', 'session finder', '搜索会话'],
    // Linux Web accepts no Mod+Shift letter defaults (browser-reserved); users bind it in Keyboard settings.
    defaults: {
      'desktop:macos': binding, 'desktop:windows': binding, 'desktop:linux': binding,
      'web:macos': binding, 'web:windows': binding,
    },
    regions: ['page', 'editable'],
    modals: ['sidebar', 'session-finder'],
    resolve: () => ({ status: 'handled', run: toggle }),
  }), 'session-finder: shortcut');

  const { face, dispose } = settingsController(ctx.configForms.get(ROW_ID));
  ctx.effect(() => dispose, 'session-finder: settings form');
  ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: NS,
    inject: () => ({ ...face, loadStatus: api.status }),
  }, SettingsPage)), 'session-finder: settings page');

  ctx.effect(() => () => { locating?.abort(); }, 'session-finder: locate');
}
