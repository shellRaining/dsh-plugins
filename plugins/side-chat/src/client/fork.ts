// 请宿主端派生侧边会话，以及派生后的标题编号。
import { FORK_PATH, type ForkReply } from '../shared/protocol.ts';

function isForkReply(value: unknown): value is ForkReply {
  if (typeof value !== 'object' || value === null) return false;
  const reply = value as Readonly<Record<string, unknown>>;
  return reply.ok === true
    ? typeof reply.sessionId === 'string'
    : reply.ok === false && typeof reply.code === 'string' && typeof reply.message === 'string';
}

/** 截取主会话最近一次完成的轮次，派生一个侧边会话。网络错误时抛出。 */
export async function requestFork(sessionId: string): Promise<ForkReply> {
  // 用相对地址，DSH 挂在反向代理的子路径下时也能找到接口。
  const url = `${FORK_PATH.slice(1)}?${new URLSearchParams({ session: sessionId }).toString()}`;
  const response = await fetch(url, { method: 'POST', credentials: 'same-origin' });
  const reply: unknown = await response.json().catch(() => undefined);
  if (isForkReply(reply)) return reply;
  // 插件更新后还没重启 DSH 时，宿主端没有这个接口。
  return { ok: false, code: 'unavailable', message: `the side chat Host half did not answer (HTTP ${response.status})` };
}

/** 与 DSH 派生会话相同的编号：末尾有 `(n)` 或 `（n）` 时递增，否则补 ` (1)`，直到不和已有标题重复。 */
export function forkTitle(title: string, taken: ReadonlySet<string>): string {
  let next = title;
  do {
    next = /(?:\(\d+\)|（\d+）)$/u.test(next)
      ? next.replace(/\d+(?=[)）]$)/u, number => String(BigInt(number) + 1n))
      : `${next} (1)`;
  } while (taken.has(next));
  return next;
}
