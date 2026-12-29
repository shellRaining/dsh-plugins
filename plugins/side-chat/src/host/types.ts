// DSH 宿主端里本插件用到的最小接口，按 0.3.0-rc.5 和 0.4.0-rc.2 的源码核对。
// 只描述结构，不导入宿主内部包。

// ---- api-session-controller：ctx.sessionController

export interface ForkValue {
  readonly sessionId: string;
}

/** 派生出的会话继承到的状态；提供它的宿主插件没有启用时，没有对应的键。 */
export interface InheritedState {
  readonly todos?: readonly unknown[] | null;
  readonly plan?: { readonly active: boolean; readonly pending: boolean };
  readonly goal?: {
    readonly goal: { readonly id: string; readonly revision: number };
    readonly updatedAt: number;
  } | null;
}

export interface ForkedSession {
  /** 从主会话继承的事件数，之后的事件属于子会话自己。 */
  readonly inheritedEventCount: number;
  readEvents(from: number, toExclusive: number): Promise<readonly { readonly type: string; readonly data: unknown }[]>;
  append(type: 'todo/write', data: { readonly todos: readonly [] }): unknown;
  append(type: 'plan/mode', data: { readonly active: false }): unknown;
  append(type: 'goal/change', data: {
    readonly kind: 'goal/change';
    readonly version: 1;
    readonly operation: 'clear';
    readonly cleared: { readonly id: string; readonly revision: number };
    readonly clearedAt: number;
  }): unknown;
}

export interface ForkedAgent {
  readonly inbox: { clear(): void };
  readonly session: ForkedSession;
}

export interface AgentContext {
  readonly sessionProjections: {
    getProjections(session: ForkedSession, keys: readonly (keyof InheritedState)[]): { readonly values: InheritedState };
  };
}

export interface ForkPlan {
  readonly cut: { readonly kind: 'latest-started' };
  /** 写进子会话 header 的来源标记。 */
  readonly meta: { readonly origin: 'side'; readonly parentSession: string };
  /** 子会话发布前、挂载智能体预设前运行。 */
  readonly beforePresetMount: (agentCtx: AgentContext, agent: ForkedAgent) => void;
  /** 子会话发布前、挂载智能体预设后运行，此时预设注册的投影已经可读。 */
  readonly afterPresetMount: (agentCtx: AgentContext, agent: ForkedAgent) => Promise<void>;
}

export interface SessionController {
  /** 0.4 起不再识别 `origin`，会派生成普通会话。 */
  fork(request: { readonly sessionId: string; readonly origin: 'side' }): Promise<ForkValue>;
  /** 0.4 新增；`plan` 抛出的错误原样传给调用方，此时还没有创建任何会话。 */
  forkSession?(
    sessionId: string,
    plan: (source: { readonly header: { readonly origin?: string } }) => ForkPlan,
  ): Promise<ForkValue>;
}

// ---- client-connection：ctx.connection

export interface Connection {
  readonly fetch: {
    /** `/api` 下的精确路由。DSH 先校验来源和登录，再拒绝主人以外的访问者。 */
    register(route: {
      readonly path: string;
      readonly methods: readonly ['POST'];
      readonly requestBody: 'buffered';
      readonly fetch: (request: Request) => Promise<Response>;
    }): () => Promise<void>;
  };
}

export interface HostServices {
  effect(factory: () => () => Promise<void>, label: string): void;
  readonly logger: { warn(message: string): void };
  readonly sessionController: SessionController;
  readonly connection: Connection;
}

export interface HostContext {
  /** 所列服务都可用时在子作用域里运行 `apply`。 */
  inject(deps: readonly ('sessionController' | 'connection')[], apply: (scope: HostServices) => void): void;
}
