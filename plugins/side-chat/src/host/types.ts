// DSH 宿主端里本插件用到的最小接口，按 0.3.0-rc.5 和 0.4.0-rc.1 的源码核对。
// 只描述结构，不导入宿主内部包。

// ---- api-session-controller：ctx.sessionController

export interface ForkValue {
  readonly sessionId: string;
}

export interface ForkPlan {
  readonly cut: { readonly kind: 'latest-completed-turn' };
  /** 写进子会话 header 的来源标记。 */
  readonly meta: { readonly origin: 'side'; readonly parentSession: string };
  /** 子会话发布前、挂载智能体预设前运行。 */
  readonly beforePresetMount: (agentCtx: unknown, agent: { readonly inbox: { clear(): void } }) => void;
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
