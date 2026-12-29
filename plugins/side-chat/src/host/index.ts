// 宿主端入口：给浏览器端提供派生侧边会话的接口。
// DSH 0.4 的 `session.fork` 不再接受 `origin: 'side'`，浏览器端只能派生出普通会话，
// 只有宿主端的 `forkSession` 能写入这个标记，所以派生放在这里。展示和归档仍由浏览器端完成。
import { FORK_PATH, type ForkReply } from '../shared/protocol.ts';
import type { AgentContext, ForkedAgent, HostContext, SessionController } from './types.ts';

export const name = 'dsh-side-chat';

/** 子会话已经创建，只是没能归入主会话所在的工作区；错误详情里带有它的 id。 */
const ATTACH_FAILED = 'session/workspace-attach-failed';

/** 继承的历史里最后一份任务清单是否还有没完成的项。 */
function hasUnfinishedTodo(data: unknown): boolean {
  const todos = typeof data === 'object' && data !== null ? (data as { readonly todos?: unknown }).todos : undefined;
  return Array.isArray(todos)
    && todos.some((todo: { readonly status?: unknown } | null) => todo?.status !== 'completed');
}

/**
 * 主会话的任务清单、plan 模式和目标都不带进侧边会话，做法与官方侧聊包 dsh-client-ui-sidechat 一致。
 * 只清除确实还在生效的状态，避免往子会话里写多余的事件。
 */
async function dropInheritedState(agentCtx: AgentContext, { session }: ForkedAgent): Promise<void> {
  const inherited = await session.readEvents(0, session.inheritedEventCount);
  const { todos, plan, goal } = agentCtx.sessionProjections.getProjections(session, ['todos', 'plan', 'goal']).values;
  // `todos` 每轮开始时清空，宿主的未完成提醒却直接看最后一次写入，两处都要检查。
  if ((todos?.length ?? 0) > 0 || hasUnfinishedTodo(inherited.findLast(event => event.type === 'todo/write')?.data)) {
    session.append('todo/write', { todos: [] });
  }
  if (plan?.active === true || plan?.pending === true) session.append('plan/mode', { active: false });
  if (goal != null) {
    session.append('goal/change', {
      kind: 'goal/change',
      version: 1,
      operation: 'clear',
      cleared: { id: goal.goal.id, revision: goal.goal.revision + 1 },
      clearedAt: Math.max(Date.now(), goal.updatedAt),
    });
  }
}

async function forkSide(controller: SessionController, sessionId: string): Promise<string> {
  // 0.3 没有 forkSession，它的 fork 接受 origin。插件不再支持 0.3 后删掉这一支。
  if (controller.forkSession === undefined) {
    return (await controller.fork({ sessionId, origin: 'side' })).sessionId;
  }
  const child = await controller.forkSession(sessionId, ({ header }) => {
    // 0.3 的 fork 自带这项检查：子智能体的审批策略不能脱离委派关系被继承，侧边会话也不嵌套。
    if (header.origin === 'subagent' || header.origin === 'side') {
      throw new Error(`a ${header.origin} session cannot be the source of a side chat`);
    }
    return {
      // 切在最后一条已保存的事件，正在运行的轮次也带上，没结束的部分由宿主补上收尾。
      cut: { kind: 'latest-started' },
      meta: { origin: 'side', parentSession: sessionId },
      // 继承的历史里可能有主会话还没处理的排队消息，侧边会话不替它执行。
      beforePresetMount: (_agentCtx, agent) => { agent.inbox.clear(); },
      afterPresetMount: dropInheritedState,
    };
  });
  return child.sessionId;
}

function failureOf(error: unknown): { readonly code: string; readonly message: string; readonly childId?: string } {
  const { code, message, details } = (typeof error === 'object' && error !== null ? error : {}) as {
    readonly code?: unknown;
    readonly message?: unknown;
    readonly details?: { readonly sessionId?: unknown };
  };
  const childId = code === ATTACH_FAILED ? details?.sessionId : undefined;
  return {
    code: typeof code === 'string' ? code : 'internal',
    message: typeof message === 'string' ? message : String(error),
    ...(typeof childId === 'string' ? { childId } : {}),
  };
}

export function apply(ctx: HostContext): void {
  ctx.inject(['sessionController', 'connection'], (scope) => {
    const answer = async (sessionId: string): Promise<ForkReply> => {
      try {
        return { ok: true, sessionId: await forkSide(scope.sessionController, sessionId) };
      } catch (error) {
        const { code, message, childId } = failureOf(error);
        if (childId === undefined) return { ok: false, code, message };
        scope.logger.warn(`[side-chat] ${message}`);
        return { ok: true, sessionId: childId };
      }
    };
    scope.effect(() => scope.connection.fetch.register({
      path: FORK_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        const sessionId = new URL(request.url).searchParams.get('session') ?? '';
        return Response.json(await answer(sessionId), { headers: { 'cache-control': 'no-store' } });
      },
    }), `${name}: fork route`);
  });
}
