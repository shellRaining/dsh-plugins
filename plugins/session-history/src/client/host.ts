// DSH 客户端里本插件用到的最小接口，按 0.3.0-rc.5 与 0.4.0-rc.2 的源码核对。
// 只描述结构，不导入宿主内部包；上游改动时先在这里对照。
import type { ComponentType, ReactNode } from 'react';

export type Translate = (key: string, params?: Readonly<Record<string, string | number>>) => string;

/** 宿主的可观察快照：两次变化之间 getSnapshot 返回同一个引用。 */
export interface Observable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** 渲染器按快照源生成的选择器 Hook（`useSessions`、inject `hooks` 等）。 */
export type SelectorHook<T> = <S>(selector: (snapshot: T) => S, isEqual?: (a: S, b: S) => boolean) => S;

export interface RemoteFailure {
  readonly code: string;
  readonly message: string;
}

export type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RemoteFailure };

// ---- session-controller：ctx.sessions

export interface SessionSummary {
  readonly id: string;
  /** 持久化标题；没有时 displayTitle 会退回目录名或 ID。 */
  readonly title?: string;
  readonly displayTitle: string;
  readonly cwd?: string;
  /** 持久来源：`subagent`；0.2.3-alpha.3 起还有侧边对话 `side`，0.3.0-alpha.1 起还有 `rewind`。 */
  readonly origin?: string;
  readonly running: boolean;
  readonly blank: boolean;
  readonly updatedAt: number;
}

export interface SessionListState {
  /** 宿主列表成员；byId 还可能含有不在列表里的子代理行。 */
  readonly ids: readonly string[];
  readonly byId: Readonly<Record<string, SessionSummary | undefined>>;
  readonly phase: string;
}

export interface SessionReference {
  readonly sessionId: string;
  release(): void;
}

export interface SessionSearchItem {
  readonly sessionId: string;
  readonly snippet: string;
  /** 0.4 起：片段来自哪个字段，`title` 表示只命中标题。 */
  readonly field?: string;
}

/** 若干批 `matches` 之后以一帧 `done` 结束；失败时迭代抛错。 */
export type SessionSearchFrame =
  | { readonly type: 'matches'; readonly items: readonly SessionSearchItem[] }
  | {
    readonly type: 'done';
    /** 宿主没有全文索引时为 false。 */
    readonly available: boolean;
    /** 索引还没覆盖全部会话时为 false。 */
    readonly complete: boolean;
    /** 命中的会话超过本次上限。 */
    readonly hasMore: boolean;
    readonly progress?: { readonly state: 'indexing' | 'settled' | 'failed' };
  };

export interface SessionsService {
  readonly list: Observable<SessionListState>;
  retain(target: string, options: {
    readonly source: string;
    readonly facets?: Readonly<Record<string, true>>;
    readonly signal?: AbortSignal;
  }): SessionReference;
  /** 0.4 用 `searchStream` 取代了它。 */
  search?(query: string, signal: AbortSignal): Promise<RemoteResult<{
    readonly items: readonly SessionSearchItem[];
    readonly hasMore: boolean;
  }>>;
  /**
   * 0.4 起。默认排除已归档会话；`expanded` 把每次的结果上限从 20 提到 100，`seen` 跳过已经拿到的会话来取下一页，
   * `continuation` 表示翻页或重查同一个词。
   */
  searchStream?(request: {
    readonly query: string;
    readonly archived: 'include';
    readonly expanded: true;
    readonly seen: readonly string[];
    readonly continuation: boolean;
  }, signal: AbortSignal): AsyncIterable<SessionSearchFrame>;
}

// ---- workspace-controller：ctx.workspaces

export interface WorkspaceView {
  readonly workspaceId: string;
  /** 工作区的目录；0.4 起是默认环境的主目录，会随编辑改变，也可能与其他工作区相同。 */
  readonly path: string;
  readonly title: string;
  readonly sessionIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkspaceSnapshot {
  readonly items: readonly WorkspaceView[];
  readonly pinnedSessionIds: readonly string[];
  readonly archivedSessionIds: readonly string[];
  readonly phase: string;
}

export interface WorkspacesService {
  readonly list: Observable<WorkspaceSnapshot>;
}

/** 归档被拒时宿主抛出的错误：按 name 识别，客户端插件之间不共享错误类。 */
export interface WorkspaceArchiveError extends Error {
  readonly rpcError: RemoteFailure;
}

// ---- ui-workspace（或 dsh-workspace-folders）：ctx.uiWorkspace

export interface UiWorkspaceService {
  openSession(target: string): void;
  openWorkspace(workspaceId: string, beforeOpen?: (sessionId: string) => void): Promise<void>;
  archiveSession(sessionId: string, options?: { readonly stopActivity?: boolean }): Promise<void>;
  unarchiveSession(sessionId: string): Promise<void>;
}

// ---- ui-layout：ctx.layout

export interface LayoutService {
  /** 当前主面板；null 表示显示会话。 */
  readonly panelInfo: Observable<{ readonly activePanelId: string | null }>;
  selectPanel(panelId: string | null): void;
}

// ---- client-shortcuts：ctx.shortcuts

export type ShortcutModifier = 'primary' | 'alt' | 'shift';
export type ShortcutProfile = 'desktop:macos' | 'desktop:windows' | 'desktop:linux' | 'web:macos' | 'web:windows' | 'web:linux';
export type ShortcutResolution =
  | { readonly status: 'handled'; run(): void }
  | { readonly status: 'blocked'; readonly reason: string }
  | { readonly status: 'pass' };

export interface ShortcutsService {
  /** 重复的 id、与已注册命令重叠的默认键位都会抛错。 */
  register(command: {
    readonly id: string;
    readonly label: () => string;
    readonly aliases: readonly string[];
    readonly defaults: Readonly<Partial<Record<ShortcutProfile, { readonly code: string; readonly modifiers: readonly ShortcutModifier[] }>>>;
    readonly regions: readonly ('page' | 'editable' | 'terminal')[];
    /** Web 和 Linux 上允许在这些模态层打开时触发。 */
    readonly modals: readonly string[];
    resolve(context: { readonly modal: string | null }): ShortcutResolution;
  }): () => void;
}

// ---- client resources：ctx.resources 与 useResource

export interface ResourceProvider<V> {
  readonly protocol: string;
  open(address: string, context: { readonly signal: AbortSignal }): AsyncIterable<RemoteResult<V>>;
}

export interface ResourcesService {
  register<V>(provider: ResourceProvider<V>): () => void;
}

export interface ResourceSnapshot<V> {
  readonly status: string;
  readonly value: V | undefined;
  readonly failure: RemoteFailure | undefined;
}

export type UseResource = <V>(address: string) => ResourceSnapshot<V>;

// ---- ui-context-menu：ctx.contextMenus

export interface SessionMenuTarget {
  readonly sessionId: string;
  readonly displayTitle: string;
}

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: { readonly key: string };
  readonly separatorBefore?: boolean;
  run(): void;
}

export interface ContextMenus {
  register(contribution: {
    readonly id: string;
    readonly target: 'session';
    readonly order: number;
    readonly observe?: (target: SessionMenuTarget) => readonly Observable<unknown>[];
    resolve(target: SessionMenuTarget): readonly MenuItem[];
  }): () => void;
}

// ---- locale 与 slots

export interface LocaleSnapshot {
  readonly active: string;
  readonly revision: number;
}

export interface LocaleService extends Observable<LocaleSnapshot> {
  register(ns: string, locale: string, dict: Readonly<Record<string, string>>): () => void;
  bind(ns: string): Translate;
}

export interface SlotsService {
  /** 等待目标 slot 声明后执行回调，声明撤销时一并撤销回调里的注册。 */
  inject(name: string, callback: () => unknown): () => void;
  register<P>(definition: Readonly<Record<string, unknown>>, component: ComponentType<P>): () => void;
}

/** session 作用域子 slot 的会话区域；`session` 传 SessionReference。 */
export type SessionProviderComponent = ComponentType<{
  readonly session?: SessionReference | undefined;
  readonly children: ReactNode;
}>;

export type RenderSlot = (name: string, owner: object) => ReactNode;

export type RenderFactorySlot = (
  name: string,
  props: object,
  options?: { readonly slots?: Readonly<Record<string, ComponentType<{ readonly renderSlot: RenderSlot }>>> },
) => ReactNode;

// ---- ui-conversation：会话作用域里的标准 Hook

export interface SessionSnapshot {
  readonly running: boolean;
  readonly blank: boolean;
  readonly awaitingFirstTurn: boolean;
  readonly promptAttempted: boolean;
  readonly openState: 'cold' | 'loading' | 'open' | 'error';
}

export interface ConversationSnapshot {
  readonly activeTargets: { readonly size: number };
}

export interface Scope {
  effect(factory: () => (() => void) | void, label?: string): void;
}

export interface ClientContext extends Scope {
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  readonly sessions: SessionsService;
  readonly workspaces: WorkspacesService;
  readonly uiWorkspace: UiWorkspaceService;
  readonly layout: LayoutService;
  readonly resources: ResourcesService;
  /** 依赖全部就绪后执行，缺少可选服务时不激活这部分。 */
  inject(deps: readonly ['contextMenus'], apply: (scope: Scope & { readonly contextMenus: ContextMenus }) => void): void;
  inject(deps: readonly ['shortcuts'], apply: (scope: Scope & { readonly shortcuts: ShortcutsService }) => void): void;
}
