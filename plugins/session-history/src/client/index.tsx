// 客户端入口：侧栏面板入口、主面板、会话记录预览、已归档会话的输入框接管，
// 侧栏会话右键菜单里的“在历史会话中查看”，以及打开本页的快捷键。
import type {
  ClientContext, Observable, RemoteFailure, ResourceProvider, SessionReference, WorkspaceArchiveError,
} from './host.ts';
import { ArchiveIcon, EyeIcon } from './icons.tsx';
import { EN, LOCALE_NS, ZH } from './locale.ts';
import { ALL_GROUP } from './model.ts';
import { PREVIEW_SLOT, SessionHistoryPage, type ContentHits, type PageInjected, type PreviewValue } from './page.tsx';
import {
  ArchivedComposer, PreviewConversation, type ActionResult, type ArchivedComposerInjected, type PreviewConversationInjected,
} from './preview.tsx';
import { createBrowserStore, createValue } from './state.ts';
import { installStyle } from './styles.ts';

const PLUGIN = '@shellraining/dsh-session-history';
/** 主面板与侧栏入口共用的 id。 */
const PANEL_ID = 'session-history';
const RESOURCE_PROTOCOL = 'sessionhistory';
const RESOURCE_PREFIX = `dsh-resource://${RESOURCE_PROTOCOL}/session/`;
const MENU_ICON_KEY = 'sessionHistory.preview';
const REFERENCE_SOURCE = 'sessionHistory';
const COMMAND_ID = 'sessionHistory.toggle';
/** 内容检索最多取这么多页，每页 100 个会话。很短的词几乎每个会话都命中，不能无限取下去。 */
const CONTENT_PAGES = 5;
/** ⌘⇧H / Ctrl+Shift+H。Web 的 ⌘⌥H 在 macOS 上是系统的“隐藏其他应用”，所以 Web 也用 Shift。 */
const BINDING = { code: 'KeyH', modifiers: ['primary', 'shift'] } as const;

function previewAddress(sessionId: string): string {
  return `${RESOURCE_PREFIX}${encodeURIComponent(sessionId)}`;
}

function sessionIdOf(address: string): string | undefined {
  if (!address.startsWith(RESOURCE_PREFIX)) return undefined;
  try {
    const id = decodeURIComponent(address.slice(RESOURCE_PREFIX.length));
    return id === '' || id.includes('/') ? undefined : id;
  } catch (_malformed) {
    return undefined;
  }
}

function failure(code: string, error: unknown): RemoteFailure {
  return { code, message: error instanceof Error ? error.message : String(error) };
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => { signal.addEventListener('abort', () => { resolve(); }, { once: true }); });
}

/** 宿主拒绝归档的原因：仍有任务在运行时返回 active。 */
function archiveFailure(error: unknown): ActionResult {
  if (error instanceof Error && error.name === 'WorkspaceArchiveError'
    && (error as WorkspaceArchiveError).rpcError.code === 'workspace/session-active') {
    return { ok: false, reason: 'active' };
  }
  return { ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) };
}

async function attempt(action: () => Promise<void>): Promise<ActionResult> {
  try {
    await action();
    return { ok: true };
  } catch (error) {
    return archiveFailure(error);
  }
}

function PanelIcon({ size }: { readonly size: number }) {
  return <ArchiveIcon size={size} />;
}

export const name = 'session-history';
export const inject = ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout', 'resources'];

export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(LOCALE_NS);
  ctx.effect(() => {
    const disposeZh = ctx.locale.register(LOCALE_NS, 'zh', ZH);
    const disposeEn = ctx.locale.register(LOCALE_NS, 'en', EN);
    return () => { disposeEn(); disposeZh(); };
  }, `${PLUGIN}: copy`);
  ctx.effect(() => installStyle(document), `${PLUGIN}: stylesheet`);

  const store = createBrowserStore();
  /** 宿主能否检索对话内容；第一次检索得知不可用后改为 false。 */
  const contentIndex = createValue(true);
  const searchFocus = createValue(false);
  const localeId: Observable<string> = {
    getSnapshot: () => ctx.locale.getSnapshot().active,
    subscribe: listener => ctx.locale.subscribe(listener),
  };
  const isArchived = (sessionId: string): boolean =>
    ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(sessionId);

  // 会话记录作为客户端资源：有组件订阅时保留会话并组装对话，最后一个订阅者离开时释放。
  const provider: ResourceProvider<PreviewValue> = {
    protocol: RESOURCE_PROTOCOL,
    async *open(address, { signal }) {
      const sessionId = sessionIdOf(address);
      if (sessionId === undefined) {
        yield { ok: false, error: { code: 'session-history/invalid-address', message: address } };
        return;
      }
      if (signal.aborted) return;
      let reference: SessionReference;
      try {
        reference = ctx.sessions.retain(sessionId, { source: REFERENCE_SOURCE, facets: { conversation: true }, signal });
      } catch (error) {
        yield { ok: false, error: failure('session-history/unavailable', error) };
        return;
      }
      try {
        yield { ok: true, value: { reference } };
        await waitForAbort(signal);
      } finally {
        reference.release();
      }
    },
  };
  ctx.effect(() => ctx.resources.register(provider), `${PLUGIN}: preview resource`);

  const searchContent = async (query: string, signal: AbortSignal, refresh: boolean): Promise<ContentHits> => {
    const hits = new Map<string, string>();
    if (ctx.sessions.searchStream !== undefined) {
      let indexing = false;
      // 分组和归档状态在取回之后才筛选，只取第一页会漏掉排在后面的会话。
      for (let page = 0; page < CONTENT_PAGES; page += 1) {
        const seen = [...hits.keys()];
        let hasMore = false;
        const frames = ctx.sessions.searchStream({
          query, archived: 'include', expanded: true, seen, continuation: refresh || page > 0,
        }, signal);
        for await (const frame of frames) {
          if (frame.type === 'done') {
            contentIndex.set(frame.available);
            indexing = !frame.complete && (frame.progress?.state ?? 'indexing') === 'indexing';
            hasMore = frame.hasMore;
            break;
          }
          // 只命中标题时片段就是标题，行里已经有了。
          for (const item of frame.items) hits.set(item.sessionId, item.field === 'title' ? '' : item.snippet);
        }
        if (!hasMore || hits.size === seen.length) break;
      }
      return { hits, indexing };
    }
    // 以下是 0.3 的接口，不再支持 0.3 后删掉。
    const result = await ctx.sessions.search?.(query, signal);
    if (result === undefined) {
      contentIndex.set(false);
      return { hits, indexing: false };
    }
    if (!result.ok) {
      // 0.3 的全文索引默认关闭（session-query-sqlite 的 openAt: never），宿主只返回这条说明，没有专用错误码。
      if (/disabled/i.test(result.error.message)) contentIndex.set(false);
      throw new Error(result.error.message);
    }
    contentIndex.set(true);
    for (const item of result.value.items) hits.set(item.sessionId, item.snippet);
    return { hits, indexing: false };
  };
  const pageInjected: PageInjected = {
    hooks: { browser: store, localeId, contentIndex, searchFocus },
    update: patch => { store.update(patch); },
    searchFocused: () => { searchFocus.set(false); },
    openSession: (sessionId) => { ctx.uiWorkspace.openSession(sessionId); },
    // 归档的若正是主视图会话，ui-workspace 会清空主视图并切回会话面板；本页发起的归档留在本页。
    archive: (sessionId, stopActivity) => attempt(async () => {
      await ctx.uiWorkspace.archiveSession(sessionId, { stopActivity });
      ctx.layout.selectPanel(PANEL_ID);
    }),
    searchContent,
    previewAddress,
  };
  const previewInjected: PreviewConversationInjected = {
    openWorkspace: (workspaceId, beforeOpen) => ctx.uiWorkspace.openWorkspace(workspaceId, beforeOpen),
  };
  // 在预览里原地取消归档：会话回到侧栏，预览的输入框恢复可用，要完整界面再点“打开会话”。
  const composerInjected: ArchivedComposerInjected = {
    unarchive: sessionId => attempt(() => ctx.uiWorkspace.unarchiveSession(sessionId)),
  };

  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: LOCALE_NS,
    children: { [PREVIEW_SLOT]: { kind: 'single', scope: 'session' } },
    inject: () => pageInjected,
  }, SessionHistoryPage)), `${PLUGIN}: page`);
  ctx.effect(() => ctx.slots.inject(PREVIEW_SLOT, () => ctx.slots.register({
    name: PREVIEW_SLOT,
    inject: () => previewInjected,
  }, PreviewConversation)), `${PLUGIN}: preview`);
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    locale: LOCALE_NS,
    label: () => t('panel'),
  }, PanelIcon)), `${PLUGIN}: sidebar entry`);
  // 已归档会话不能进主视图，只会出现在本页的预览里；这里把它的输入框换成只读说明。
  ctx.effect(() => ctx.slots.inject('conversation.composer', () => ctx.slots.register({
    name: 'conversation.composer',
    priority: -20,
    locale: LOCALE_NS,
    select: ({ sessionId }: { readonly sessionId: string | undefined }) =>
      sessionId !== undefined && isArchived(sessionId) ? { sessionId } : null,
    inject: () => composerInjected,
  }, ArchivedComposer)), `${PLUGIN}: archived composer`);

  // 侧栏会话菜单：已归档会话点开只会提示先取消归档，这里提供直接查看的入口。
  ctx.inject(['contextMenus'], (scope) => {
    scope.effect(() => ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
      name: 'contextMenu.icon',
      key: MENU_ICON_KEY,
    }, EyeIcon)), `${PLUGIN}: menu icon`);
    scope.effect(() => scope.contextMenus.register({
      id: 'sessionHistory.preview',
      target: 'session',
      order: 50,
      observe: () => [ctx.workspaces.list, ctx.locale],
      resolve: target => isArchived(target.sessionId)
        ? [{
          id: 'preview',
          label: t('menu.preview'),
          icon: { key: MENU_ICON_KEY },
          run: () => {
            store.update({ group: ALL_GROUP, status: 'archived', query: '', selected: target.sessionId, notice: undefined });
            ctx.layout.selectPanel(PANEL_ID);
          },
        }]
        : [],
    }), `${PLUGIN}: session menu`);
  });

  // 快捷键在本页和当前会话之间切换，打开时把焦点放进搜索框。用户可以在“键盘快捷键”设置里改键。
  const toggle = (): void => {
    if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) {
      ctx.layout.selectPanel(null);
      return;
    }
    searchFocus.set(true);
    ctx.layout.selectPanel(PANEL_ID);
  };
  ctx.inject(['shortcuts'], (scope) => {
    scope.effect(() => scope.shortcuts.register({
      id: COMMAND_ID,
      label: () => t('command.toggle'),
      aliases: ['session history', 'archived sessions', '历史会话', '已归档会话'],
      // Linux 上 Ctrl+H 系列留给输入框（退格），Web 版也不接受 Mod+Shift+字母，所以 Linux 不设默认键位，留给用户自己绑定。
      defaults: {
        'desktop:macos': BINDING, 'desktop:windows': BINDING,
        'web:macos': BINDING, 'web:windows': BINDING,
      },
      regions: ['page', 'editable'],
      modals: ['sidebar'],
      resolve: ({ modal }) => modal !== null && modal !== 'sidebar'
        ? { status: 'pass' }
        : { status: 'handled', run: toggle },
    }), `${PLUGIN}: shortcut`);
  });
}
