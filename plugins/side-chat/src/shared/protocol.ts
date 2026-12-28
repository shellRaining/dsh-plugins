// 浏览器端和宿主端共用的派生接口约定，只放类型和常量。

/** 派生接口：`POST`，查询参数 `session` 是主会话 id。 */
export const FORK_PATH = '/api/side-chat/fork';

export type ForkReply =
  | { readonly ok: true; readonly sessionId: string }
  | { readonly ok: false; readonly code: string; readonly message: string };
