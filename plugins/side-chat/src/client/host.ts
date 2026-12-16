// DSH 客户端里本插件用到的最小接口，按 0.2.3-alpha.2 的源码核对。
// 只描述结构，不导入宿主内部包。
import type { ComponentType } from 'react';

export type TranslateParams = Readonly<Record<string, string | number>>;
export type Translate = (key: string, params?: TranslateParams) => string;

export interface Store<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

export interface LocaleService extends Store<{ readonly revision: number }> {
  register(ns: string, locale: string, dict: Readonly<Record<string, string>>): () => void;
  bind(ns: string): Translate;
}

export interface SlotsService {
  inject(name: string, factory: () => unknown): () => void;
  register<P>(definition: Readonly<Record<string, unknown>>, component: ComponentType<P>): unknown;
}

export interface IconProps {
  readonly size?: number | undefined;
  readonly className?: string | undefined;
}

export type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

// ---- ui-sidebar-right：ctx.sidebarRightTabs、ctx.sidebarRight 与 tab 正文

export interface GuideEntry {
  readonly id: string;
  readonly order: number;
  readonly title: () => string;
  readonly description?: () => string;
  readonly icon?: ComponentType<IconProps>;
}

export interface TabDefinition {
  readonly id: string;
  readonly kind: string;
  readonly priority?: 'extension' | 'builtin' | 'fallback';
  /** 每次按 kind 打开都新建一个标签，而不是复用同一页面。 */
  readonly multiple?: boolean;
  /** 访问过的正文在隐藏、切换会话时保持挂载。 */
  readonly keepMounted?: boolean;
  readonly title: (address: string) => string;
  readonly guide?: readonly GuideEntry[];
}

export interface TabRecord {
  readonly id: string;
  readonly kind: string;
  /** 打开标签时的地址原文；资源标签就是资源地址。 */
  readonly contentId: string;
}

export interface TabActions {
  /** 从本标签打开资源；`replaceTab: true` 让新标签在同一步取代本标签。 */
  openResource(address: string, options?: { readonly replaceTab?: boolean }): void;
}

export interface TabNavigation {
  readonly params?: unknown;
  /** 每次按地址打开或再次导航都会加一；刷新或撤销恢复的标签为 0。 */
  readonly revision: number;
}

/** `sidebar.right.pane.tab` 正文里 `useTabInfo()` 的返回值。 */
export interface TabInfo {
  readonly tab: TabRecord & {
    readonly navigation: TabNavigation;
    /** 标签记录消失或插件卸载时中止；隐藏和切换会话不会中止。 */
    readonly signal: AbortSignal;
    readonly actions: TabActions;
  };
}

export interface SidebarRightService {
  /** 当前占据主栏的会话。 */
  readonly mounted: Store<string | undefined>;
  /** 当前会话活动窗格里的活动标签。 */
  active(): TabRecord | undefined;
  /** 在当前会话的侧栏按 kind 打开页面；没有会话在屏幕上时抛错。 */
  openTab(kind: string, options?: { readonly params?: object; readonly replaceTab?: string }): void;
  /** 用户关闭或替换某类标签前的同步回调；每个 kind 只能注册一个。 */
  registerCloseHandler(kind: string, handler: (sessionId: string, tab: TabRecord) => void): () => void;
}

// ---- api-session-controller：ctx.sessions 与 ctx.remote.session

export interface ModelSelection {
  readonly provider: string;
  readonly model: string;
  readonly reasoningEffort?: string;
}

export interface SessionFace {
  readonly projections: { faceOf(key: string): { getSnapshot(): unknown } };
  prompt(content: readonly { readonly type: 'text'; readonly text: string }[], mode: 'queue' | 'steer'): Promise<RemoteResult<unknown>>;
}

export interface SessionBinding {
  readonly session: SessionFace;
}

export interface SessionReference {
  readonly ready: Promise<SessionBinding>;
  release(): void;
}

export interface SessionSummary {
  readonly blank?: boolean;
  readonly origin?: string;
}

export interface SessionsService {
  readonly list: Store<{ readonly byId: Readonly<Record<string, SessionSummary | undefined>> }>;
  /** 解析已知的子智能体地址；普通主会话返回 undefined。 */
  subagentAddress?(sessionId: string): unknown;
  /** 不传 `atSeq` 时截取最近一次完成的轮次；`origin: 'side'` 标记为侧边会话；`onCreated` 在改标题前拿到子会话 id。 */
  fork(options: {
    readonly sessionId: string;
    readonly increaseTitle?: boolean;
    readonly origin?: 'side';
    readonly onCreated?: (childId: string) => void;
  }): Promise<string>;
  retain(sessionId: string, options: { readonly source: string }): SessionReference;
  /** 借用已被保留的会话，不延长其生命周期。 */
  binding(sessionId: string): SessionBinding | undefined;
}

export interface SessionRemote {
  /** 记录会话的模型选择，同时把它存为默认模型。 */
  selectModel(request: ModelSelection & { readonly sessionId: string }): Promise<RemoteResult<unknown>>;
}

// ---- api-workspace-controller：ctx.workspaces

export interface WorkspacesService {
  /** `stopActivity` 先停止会话里正在运行的工作，否则运行中的会话会被拒绝归档。 */
  archiveSession(sessionId: string, options?: { readonly stopActivity?: boolean }): Promise<void>;
}

// ---- ui-input-trigger：`/` 输入触发（ctx.inputTriggers）

export interface TriggerSession {
  readonly sessionId: string;
}

export interface CommandOutcome {
  readonly kind: 'success' | 'error';
  readonly text?: string;
}

/** 行首命令片：输入框保留 `token`，提交其后的文字。 */
export interface CommandClaim {
  readonly name: string;
  readonly token: string;
  readonly hint?: string;
  submit(args: string, actx: unknown, attachments: readonly unknown[]): Promise<CommandOutcome>;
}

export type TriggerOutcome = 'handled' | { readonly claim: CommandClaim } | undefined;

export interface TriggerCandidate {
  readonly name: string;
  readonly label?: string;
  readonly description?: string;
  readonly icon?: ComponentType<IconProps>;
}

export interface CandidateRequest {
  readonly query: string;
  readonly position: 'leading' | 'inline';
  readonly signal: AbortSignal;
}

export interface TriggerPick {
  readonly candidate: TriggerCandidate;
  readonly session: TriggerSession;
}

export interface TriggerSource {
  readonly trigger: string;
  readonly name: string;
  readonly order?: number;
  readonly showGroupTitle?: boolean;
  candidates(session: TriggerSession, request: CandidateRequest): Promise<readonly TriggerCandidate[]>;
  onPick(pick: TriggerPick): TriggerOutcome;
  matchSpace?(session: TriggerSession, token: string): TriggerOutcome;
  matchClaim?(session: TriggerSession, token: string, signal: AbortSignal): Promise<CommandClaim | undefined>;
  matchEnter?(session: TriggerSession, line: string, signal: AbortSignal, envelope: { readonly attachments: number }): Promise<TriggerOutcome>;
}

export interface InputTriggersService {
  registerSource(source: TriggerSource): () => void;
}

// ---- 插件上下文

export interface Scope {
  effect(factory: () => (() => void) | void, label?: string): void;
}

/** `ctx.inject` 的子作用域；只保证本次请求的服务存在。 */
export interface OptionalServices extends Scope {
  readonly inputTriggers: InputTriggersService;
  readonly workspaces: WorkspacesService;
}

export interface ClientContext extends Scope {
  /** 所列服务都可用时在子作用域里运行 `apply`。 */
  inject(deps: readonly ('inputTriggers' | 'workspaces')[], apply: (scope: OptionalServices) => void): void;
  readonly locale: LocaleService;
  readonly slots: SlotsService;
  readonly sidebarRightTabs: { register(definition: TabDefinition): () => void };
  readonly sidebarRight: SidebarRightService;
  readonly sessions: SessionsService;
  readonly remote: { readonly session: SessionRemote };
}
