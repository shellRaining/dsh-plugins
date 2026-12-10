// 页面的浏览状态：选中的分组、状态筛选、搜索词和预览中的会话。
// 由插件持有，离开页面再回来时保留；刷新页面后重置。
import type { Observable } from './host.ts';
import { ALL_GROUP, type GroupKey, type StatusFilter } from './model.ts';

/**
 * 预览区需要用户处理的提示，只有归档被拒（仍在运行）和操作失败两种；成功不提示。
 * 存在插件里而不是组件里：归档主视图会话时宿主会切换面板，组件会重新挂载。
 */
export type Notice =
  | { readonly sessionId: string; readonly kind: 'active' }
  | { readonly sessionId: string; readonly kind: 'failed'; readonly message: string };

export interface BrowserState {
  readonly group: GroupKey;
  readonly status: StatusFilter;
  readonly query: string;
  readonly groupQuery: string;
  readonly selected: string | undefined;
  readonly notice: Notice | undefined;
}

export interface BrowserStore extends Observable<BrowserState> {
  update(patch: Partial<BrowserState>): void;
}

export const INITIAL_STATE: BrowserState = {
  group: ALL_GROUP,
  status: 'all',
  query: '',
  groupQuery: '',
  selected: undefined,
  notice: undefined,
};

export function createBrowserStore(): BrowserStore {
  let state = INITIAL_STATE;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(patch) {
      const next = { ...state, ...patch };
      if ((Object.keys(next) as (keyof BrowserState)[]).every(key => next[key] === state[key])) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

export interface ValueStore<T> extends Observable<T> {
  set(value: T): void;
}

/** 单个值的可观察容器，值不变时不通知。 */
export function createValue<T>(initial: T): ValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}
