// 客户端入口：注册启动页标签类型（kind `side-chat`）及其引导页卡片和正文，`/side`、`/btw`
// 两个命令，以及关闭侧边会话标签时的归档。会话本身由 DSH 内置的会话标签展示。
import { PluginArtworkSubagent } from '@deepseek-ai/dsh-client-ui-primitives';
import { sideChatSource } from './commands.ts';
import type { ClientContext } from './host.ts';
import { LauncherBody, type LauncherProps } from './launcher.tsx';
import { EN, LOCALE_NS, ZH } from './locale.ts';
import {
  canForkSession, CHAT_KIND, chatSessionOf, isSessionNotFound, LAUNCHER_KIND, Launches, localStorageOf, TrackedSessions,
} from './side.ts';

/** Cordis 插件名，也是启动页标签类型的实现 id。 */
const PLUGIN_NAME = 'dsh-side-chat';
const GUIDE_KIND = 'guide';

export const name = PLUGIN_NAME;
// DSH 0.4 把关联服务的键名改成 `remote:session`，旧写法仍可用；0.3 只认 `.`，不再支持 0.3 后再换。
export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs', 'locale', 'sessions', 'remote', 'remote.session'];

export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(LOCALE_NS);
  ctx.effect(() => {
    const disposeZh = ctx.locale.register(LOCALE_NS, 'zh', ZH);
    const disposeEn = ctx.locale.register(LOCALE_NS, 'en', EN);
    return () => { disposeEn(); disposeZh(); };
  }, `${PLUGIN_NAME}: copy`);

  const tracked = new TrackedSessions(localStorageOf(window));
  // 没有工作区服务时不归档，侧边会话留在列表里。
  let archive: ((sessionId: string) => void) | undefined;
  let disposed = false;
  const launches = new Launches({
    sessions: ctx.sessions,
    remote: ctx.remote.session,
    tracked,
    archive: (sessionId) => { archive?.(sessionId); },
    disposed: () => disposed,
  });

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: PLUGIN_NAME,
    kind: LAUNCHER_KIND,
    priority: 'extension',
    title: () => t('tab.title'),
    guide: [{
      id: 'side-chat',
      order: 10,
      title: () => t('guide.title'),
      description: () => t('guide.description'),
      icon: PluginArtworkSubagent,
    }],
    // 每次打开都是一次独立的派生；切换会话时正文保持挂载，派生完成后仍能在原位换成会话标签。
    multiple: true,
    keepMounted: true,
  }), `${PLUGIN_NAME}: launcher type`);
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: PLUGIN_NAME,
    locale: LOCALE_NS,
    inject: (sessionId: string): LauncherProps => ({ launches, sessions: ctx.sessions, sessionId, t, locale: ctx.locale }),
  }, LauncherBody)), `${PLUGIN_NAME}: launcher body`);
  // 后注册先清理：卸载时先标记，随之中止的启动页就不会归档刚创建的会话。
  ctx.effect(() => () => {
    disposed = true;
    launches.dispose();
  }, `${PLUGIN_NAME}: launches`);

  ctx.inject(['workspaces'], (scope) => {
    const inFlight = new Set<string>();
    scope.effect(() => {
      archive = (sessionId) => {
        if (inFlight.has(sessionId)) return;
        inFlight.add(sessionId);
        scope.workspaces.archiveSession(sessionId, { stopActivity: true }).then(
          () => {
            tracked.take(sessionId);
          },
          (error: unknown) => {
            if (isSessionNotFound(error)) {
              tracked.take(sessionId);
              return;
            }
            console.warn(`[side-chat] archiving ${sessionId} failed`, error);
          },
        ).finally(() => {
          inFlight.delete(sessionId);
        });
      };
      return () => { archive = undefined; };
    }, `${PLUGIN_NAME}: archive`);
    // 会话标签是 DSH 内置的类型，关闭回调按 kind 注册；只处理本插件创建的会话，归档成功后再清除本地记录。
    scope.effect(() => {
      try {
        return ctx.sidebarRight.registerCloseHandler(CHAT_KIND, (_owner, tab) => {
          const sessionId = chatSessionOf(tab.contentId);
          if (sessionId !== undefined && tracked.has(sessionId)) archive?.(sessionId);
        });
      } catch (error) {
        console.warn('[side-chat] side chats will not be archived on close', error);
        return undefined;
      }
    }, `${PLUGIN_NAME}: archive on close`);
  });

  // `/side [问题]` 和 `/btw [问题]`。子智能体与侧边会话不可作为侧边对话派生源。
  const onScreen = (sessionId: string): boolean => ctx.sidebarRight.mounted.getSnapshot() === sessionId;
  const eligible = (sessionId: string): boolean => onScreen(sessionId) && canForkSession(ctx.sessions, sessionId);
  const blank = (sessionId: string): boolean => ctx.sessions.list.getSnapshot().byId[sessionId]?.blank === true;
  const open = (sessionId: string, prompt: string): void => {
    if (!eligible(sessionId)) throw new Error(`${PLUGIN_NAME}: session ${sessionId} is not eligible for side chat`);
    const active = ctx.sidebarRight.active();
    // 和引导页卡片一样：当前是引导页时，由启动页取代它。
    ctx.sidebarRight.openTab(LAUNCHER_KIND, {
      params: prompt === '' ? {} : { prompt },
      ...(active?.kind === GUIDE_KIND ? { replaceTab: active.id } : {}),
    });
  };
  ctx.inject(['inputTriggers'], (scope) => {
    scope.effect(
      () => scope.inputTriggers.registerSource(sideChatSource({ t, eligible, blank, open })),
      `${PLUGIN_NAME}: slash commands`,
    );
  });
}
