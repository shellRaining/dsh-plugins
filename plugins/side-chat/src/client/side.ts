// 侧边会话的创建与回收。
//
// `/side`、`/btw` 和引导页卡片都先在侧栏打开一个启动页（kind `side-chat`）。启动页请宿主端以
// `origin: 'side'` 派生主会话、给标题加编号、补上主会话之后切换的模型、发出问题，再在原位换成 DSH 内置的
// 会话标签（ui-subagent 的 `subagentchat`）。关闭它的侧栏标签时归档。
import { forkTitle, requestFork } from './fork.ts';
import type { ModelSelection, SessionBinding, SessionReference, SessionRemote, SessionsService, Store } from './host.ts';

/** 启动页的 kind，沿用旧版侧边对话标签的值，刷新后恢复的旧标签仍有类型认领。 */
export const LAUNCHER_KIND = 'side-chat';
/** DSH 内置会话标签的 kind。 */
export const CHAT_KIND = 'subagentchat';
/** 不带查询参数时，这个地址把一个普通根会话放进侧栏，和从会话列表拖进侧栏相同。 */
const CHAT_ADDRESS = 'dsh-resource://subagentchat/session/';
const STORAGE_KEY = 'dsh-side-chat:sessions';
/** 只记最近这么多个侧边会话；更早的在关闭标签时不再归档。 */
const TRACKED_LIMIT = 200;
/** `ctx.sessions` 的引用计数按来源分组，这里只是一个标识。 */
const REFERENCE_SOURCE = 'sideChat';
const FORK_UNAVAILABLE = 'session/fork-unavailable';
const SESSION_NOT_FOUND = 'session/not-found';

/** 子智能体会话和侧边会话均不可作为侧边对话的派生源。 */
export function canForkSession(sessions: SessionsService, sessionId: string): boolean {
  const summary = sessions.list.getSnapshot().byId[sessionId];
  return summary?.origin !== 'subagent'
    && summary?.origin !== 'side'
    && sessions.subagentAddress?.(sessionId) === undefined;
}

export function isSessionNotFound(error: unknown): boolean {
  return rpcFailureOf(error)?.code === SESSION_NOT_FOUND;
}

export function chatAddress(sessionId: string): string {
  return `${CHAT_ADDRESS}${encodeURIComponent(sessionId)}`;
}

/** 从会话标签地址读出根会话 id；子智能体地址（带查询参数）和其他地址返回 undefined。 */
export function chatSessionOf(address: string): string | undefined {
  if (!address.startsWith(CHAT_ADDRESS)) return undefined;
  const encoded = address.slice(CHAT_ADDRESS.length);
  if (encoded === '' || /[/?#]/.test(encoded)) return undefined;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

export function localStorageOf(win: Window): Storage | undefined {
  try {
    return win.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * 由本插件创建的会话 id。和侧栏布局一样存在浏览器本地，刷新后关闭标签仍能认出它们；
 * 用户从会话列表拖进侧栏的其他会话不在其中，关闭时不受影响。
 */
export class TrackedSessions {
  constructor(private readonly storage: Storage | undefined) {}

  add(sessionId: string): void {
    const ids = this.read().filter(id => id !== sessionId);
    ids.push(sessionId);
    this.write(ids.slice(-TRACKED_LIMIT));
  }

  has(sessionId: string): boolean {
    return this.read().includes(sessionId);
  }

  /** 移除一个 id，返回它此前是否在记录里。 */
  take(sessionId: string): boolean {
    const ids = this.read();
    if (!ids.includes(sessionId)) return false;
    this.write(ids.filter(id => id !== sessionId));
    return true;
  }

  private read(): string[] {
    try {
      const value: unknown = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? '[]');
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  private write(ids: readonly string[]): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // 存储不可用时只是少了关闭后归档。
    }
  }
}

/** `fork-unavailable`：主会话还没有可以派生的对话；`ineligible`：子智能体或侧边会话不可派生；`create`：派生或打开会话失败；`prompt`：问题没有发出。 */
export type LaunchFailure = 'fork-unavailable' | 'ineligible' | 'create' | 'prompt';

export type LaunchState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running' }
  | { readonly kind: 'ready'; readonly sessionId: string }
  | { readonly kind: 'failed'; readonly reason: LaunchFailure; readonly detail: string };

export const IDLE: LaunchState = { kind: 'idle' };
const RUNNING: LaunchState = { kind: 'running' };

export interface LaunchDeps {
  readonly sessions: SessionsService;
  readonly remote: SessionRemote;
  readonly tracked: TrackedSessions;
  /** 归档一个侧边会话；没有归档服务时什么也不做。 */
  archive(sessionId: string): void;
  /** 插件正在卸载。此时随之中止的启动页不归档已创建的会话。 */
  disposed(): boolean;
}

class Failure extends Error {
  constructor(readonly reason: LaunchFailure, detail: string) {
    super(detail);
  }
}

/** 启动页已被关闭；只用来结束剩余步骤，不显示。 */
class Abandoned extends Error {}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function selectionOf(value: unknown): ModelSelection | undefined {
  if (!isRecord(value)) return undefined;
  const { provider, model, reasoningEffort } = value;
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return undefined;
  return { provider, model, ...(typeof reasoningEffort === 'string' && reasoningEffort !== '' ? { reasoningEffort } : {}) };
}

/** 会话下一步要用的模型：`modelSelection` 投影的 `next`，即还没用过的切换，否则是上一次请求所用。 */
function nextSelection(binding: SessionBinding | undefined): ModelSelection | undefined {
  const view = binding?.session.projections.faceOf('modelSelection').getSnapshot();
  return isRecord(view) ? selectionOf(view.next) : undefined;
}

function sameSelection(left: ModelSelection, right: ModelSelection | undefined): boolean {
  return right !== undefined && left.provider === right.provider && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort;
}

function rpcFailureOf(error: unknown): { readonly code: string; readonly message: string } | undefined {
  const rpc = isRecord(error) ? error.rpcError : undefined;
  return isRecord(rpc) && typeof rpc.code === 'string' && typeof rpc.message === 'string'
    ? { code: rpc.code, message: rpc.message }
    : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 一个启动页标签上的一次创建：派生、改标题、补选模型、发送问题。
 * 失败后重试只补做没完成的步骤，不会再派生一个会话。
 */
export class Launch implements Store<LaunchState> {
  private state: LaunchState = IDLE;
  private readonly listeners = new Set<() => void>();
  private prompt = '';
  private childId: string | undefined;
  private reference: SessionReference | undefined;
  private titled = false;
  private modelChecked = false;
  private prompted = false;
  /** 以上步骤都已完成。 */
  private settled = false;
  private discarded = false;
  private closed = false;
  /** 已在原位换成会话标签；之后启动页消失不算放弃。 */
  private handedOver = false;

  constructor(
    private readonly deps: LaunchDeps,
    private readonly parentId: string,
    private readonly signal: AbortSignal,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getSnapshot = (): LaunchState => this.state;

  /** 第一次导航到启动页时开始；之后的导航和重新挂载不会重复创建。 */
  start(prompt: string): void {
    if (this.state.kind !== 'idle' || this.isClosed()) return;
    this.prompt = prompt;
    this.run();
  }

  retry(): void {
    if (this.state.kind !== 'failed' || this.isClosed()) return;
    // 交接失败时会话已经就绪，重试只需再打开一次会话标签。
    if (this.childId !== undefined && this.settled) this.set({ kind: 'ready', sessionId: this.childId });
    else this.run();
  }

  /**
   * 会话就绪后由正文调用：在原位打开会话标签。替换在 `open` 内同步完成，
   * 启动页标签随之消失并中止，因此先标记再打开。
   */
  handOver(open: () => void): void {
    if (this.state.kind !== 'ready' || this.handedOver) return;
    this.handedOver = true;
    try {
      open();
    } catch (error) {
      this.handedOver = false;
      this.set({ kind: 'failed', reason: 'create', detail: messageOf(error) });
    }
  }

  /** 启动页标签消失时调用：放开会话引用；没换成会话标签就被关掉的，归档已创建的会话。 */
  dispose(): void {
    this.closed = true;
    const reference = this.reference;
    this.reference = undefined;
    // 换成会话标签的同一步里，会话标签已经保留了这个会话；推迟一拍再放开，免得会话被卸载又重新打开。
    if (reference !== undefined) setTimeout(() => { reference.release(); }, 0);
    if (!this.handedOver) this.discard();
  }

  private set(state: LaunchState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private run(): void {
    this.set(RUNNING);
    this.steps().then(
      (sessionId) => { if (!this.isClosed()) this.set({ kind: 'ready', sessionId }); },
      (error: unknown) => {
        if (error instanceof Abandoned || this.isClosed()) return;
        if (error instanceof Failure) {
          this.set({ kind: 'failed', reason: error.reason, detail: error.message });
          return;
        }
        console.error('[side-chat] launch failed', error);
        this.set({ kind: 'failed', reason: 'create', detail: messageOf(error) });
      },
    );
  }

  private async steps(): Promise<string> {
    const { sessions } = this.deps;
    // 主会话切换过但还没用上的模型不一定在继承的历史里（0.3 只截到最近一次完成的轮次），先记下来再补选。
    const parentNext = nextSelection(sessions.binding(this.parentId));
    const childId = this.childId ?? await this.fork();
    this.checkAbandoned();
    await this.listed(childId);
    this.checkAbandoned();
    if (!this.titled) {
      await this.rename(childId);
      this.checkAbandoned();
      this.titled = true;
    }
    const reference = this.reference ?? sessions.retain(childId, { source: REFERENCE_SOURCE });
    this.reference = reference;
    let binding: SessionBinding;
    try {
      binding = await reference.ready;
    } catch (error) {
      // 打开失败的引用不会再就绪，重试时重新保留。
      if (this.reference === reference) this.reference = undefined;
      reference.release();
      throw error;
    }
    this.checkAbandoned();
    if (!this.modelChecked) {
      if (parentNext !== undefined && !sameSelection(parentNext, nextSelection(binding))) {
        await this.selectModel(childId, parentNext);
        this.checkAbandoned();
      }
      this.modelChecked = true;
    }
    if (this.prompt !== '' && !this.prompted) {
      const result = await binding.session.prompt([{ type: 'text', text: this.prompt }], 'queue');
      this.checkAbandoned();
      if (!result.ok) throw new Failure('prompt', result.error.message);
      this.prompted = true;
    }
    this.settled = true;
    return childId;
  }

  private async fork(): Promise<string> {
    if (!canForkSession(this.deps.sessions, this.parentId)) {
      throw new Failure('ineligible', '');
    }
    const reply = await requestFork(this.parentId);
    if (!reply.ok) throw new Failure(reply.code === FORK_UNAVAILABLE ? 'fork-unavailable' : 'create', reply.message);
    this.childId = reply.sessionId;
    this.deps.tracked.add(reply.sessionId);
    return reply.sessionId;
  }

  /** 等子会话出现在会话列表里，之后才能保留它。DSH 通过事件流通知新会话，可能晚于派生接口的响应。 */
  private listed(childId: string): Promise<void> {
    const { list } = this.deps.sessions;
    const known = (): boolean => list.getSnapshot().byId[childId] !== undefined;
    if (known()) return Promise.resolve();
    return new Promise((resolve) => {
      const settle = (): void => {
        unsubscribe();
        this.signal.removeEventListener('abort', settle);
        resolve();
      };
      const unsubscribe = list.subscribe(() => { if (known()) settle(); });
      this.signal.addEventListener('abort', settle, { once: true });
    });
  }

  /** 失败不影响创建：侧边会话沿用主会话的标题。 */
  private async rename(childId: string): Promise<void> {
    const { byId } = this.deps.sessions.list.getSnapshot();
    const title = byId[this.parentId]?.title;
    if (title === undefined) return;
    const taken = new Set(Object.values(byId).flatMap(summary => summary?.title ?? []));
    try {
      const result = await this.deps.remote.rename({ sessionId: childId, title: forkTitle(title, taken) });
      if (!result.ok) console.warn(`[side-chat] rename failed: ${result.error.code}: ${result.error.message}`);
    } catch (error) {
      console.warn('[side-chat] rename failed', error);
    }
  }

  /** 失败不影响创建：侧边会话保留主会话上一次请求所用的模型。 */
  private async selectModel(childId: string, selection: ModelSelection): Promise<void> {
    try {
      const result = await this.deps.remote.selectModel({ sessionId: childId, ...selection });
      if (!result.ok) console.warn(`[side-chat] model selection failed: ${result.error.code}: ${result.error.message}`);
    } catch (error) {
      console.warn('[side-chat] model selection failed', error);
    }
  }

  /** 标签已关闭，或插件已卸载。 */
  private isClosed(): boolean {
    return this.closed || this.signal.aborted;
  }

  private checkAbandoned(): void {
    if (!this.isClosed()) return;
    this.discard();
    throw new Abandoned();
  }

  private discard(): void {
    const childId = this.childId;
    if (childId === undefined || this.discarded || this.deps.disposed()) return;
    this.discarded = true;
    this.deps.archive(childId);
  }
}

/** 按启动页标签 id 保存创建过程，标签消失时清理。 */
export class Launches {
  private readonly entries = new Map<string, Launch>();

  constructor(private readonly deps: LaunchDeps) {}

  of(tabId: string, parentId: string, signal: AbortSignal): Launch {
    const existing = this.entries.get(tabId);
    if (existing !== undefined) return existing;
    const launch = new Launch(this.deps, parentId, signal);
    this.entries.set(tabId, launch);
    const release = (): void => {
      if (this.entries.get(tabId) === launch) this.entries.delete(tabId);
      launch.dispose();
    };
    if (signal.aborted) release();
    else signal.addEventListener('abort', release, { once: true });
    return launch;
  }

  dispose(): void {
    for (const launch of this.entries.values()) launch.dispose();
    this.entries.clear();
  }
}
