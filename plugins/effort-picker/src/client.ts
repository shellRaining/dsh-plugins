// `/effort`：在当前模型公布的思考强度之间选择。
// 切换模型时带上该供应商和模型的偏好，只有还没选过时才打开强度选择。
import { IconThinkOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { mapModelSelection } from './host.ts';
import { remember, rememberedId } from './memory.ts';
import type {
  ClientContext, CommandUi, ModelDirectory, ModelDirectoryState, ModelSelection,
  PopupController, PopupSelectSpec, SelectOption, Sessions,
} from './host.ts';

export const name = 'effort-picker';
export const inject = ['locale'];

const NS = 'dsh-effort-picker';
const COMMAND = 'effort';
const PROVIDER_DEFAULT_ID = 'provider-default';
const EFFORT_ID_PREFIX = 'effort:';

// 与宿主 ui-model-selection/ModelSelect.tsx 保持一致：官方 DeepSeek 路由仅在默认即为 off 时展示 off。
const OFF_HIDDEN_PROVIDERS: ReadonlySet<string> = new Set(['deepseek-account', 'deepseek-official']);

const ZH = {
  label: '思考强度',
  description: '设置思考强度，下次切回这个模型时自动沿用',
  search: '搜索思考强度',
  empty: '当前模型没有可选的思考强度',
  noResults: '没有匹配的思考强度',
  noModel: '还没有选择模型',
  staleOption: '模型或可用强度已变更，请重新打开 /effort',
  sessionInUse: '会话正被其他正在运行的 DSH 占用，退出后重试',
  providerDefault: '默认',
};
const EN: typeof ZH = {
  label: 'Reasoning effort',
  description: 'Choose a reasoning effort to use again when you switch back to this model',
  search: 'Search efforts',
  empty: 'The current model has no reasoning efforts',
  noResults: 'No matching effort',
  noModel: 'No model is selected',
  staleOption: 'The model or available efforts changed. Reopen /effort.',
  sessionInUse: 'Another running DSH holds this session; quit it and try again',
  providerDefault: 'Default',
};

interface EffortEntry {
  readonly id: string;
  readonly effort: string | undefined;
  readonly label: string;
  readonly detail?: string;
}

function sameRoute(a: ModelSelection | null, b: ModelSelection | null): boolean {
  return a !== null && b !== null && a.provider === b.provider && a.model === b.model;
}

function reasoningOf(state: ModelDirectoryState, route: ModelSelection) {
  return state.groups.find(group => group.id === route.provider)
    ?.models.find(model => model.id === route.model)?.reasoning;
}

function effortEntriesOf(
  state: ModelDirectoryState,
  route: ModelSelection,
  providerDefaultLabel: () => string,
): EffortEntry[] {
  const reasoning = reasoningOf(state, route);
  if (reasoning === undefined) return [];
  const hidesOff = OFF_HIDDEN_PROVIDERS.has(route.provider);
  const offered = hidesOff
    ? reasoning.efforts.filter(effort => effort.id !== 'off' || effort.id === reasoning.defaultEffort)
    : reasoning.efforts;
  return [
    ...reasoning.defaultEffort === undefined
      ? [{ id: PROVIDER_DEFAULT_ID, effort: undefined, label: providerDefaultLabel() }]
      : [],
    ...offered.map(effort => ({
      id: `${EFFORT_ID_PREFIX}${effort.id}`,
      effort: effort.id,
      label: effort.name,
      ...effort.description === undefined ? {} : { detail: effort.description },
    })),
  ];
}

// 选择框打开期间，其他窗口可能已经切换了模型。旧选项不能提交给新模型。
function optionId(route: ModelSelection, entry: EffortEntry): string {
  return JSON.stringify([route.provider, route.model, entry.id]);
}

function effortOptions(state: ModelDirectoryState, providerDefaultLabel: () => string): SelectOption[] {
  const current = state.current;
  if (current === null) return [];
  const reasoning = reasoningOf(state, current);
  const active = current.reasoningEffort ?? reasoning?.defaultEffort;
  return effortEntriesOf(state, current, providerDefaultLabel).map(entry => ({
    id: optionId(current, entry),
    label: entry.label,
    ...entry.detail === undefined ? {} : { detail: entry.detail },
    ...entry.effort === active ? { active: true } : {},
  }));
}

function withEffort(route: ModelSelection, reasoningEffort: string | undefined): ModelSelection {
  return {
    provider: route.provider,
    model: route.model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  };
}

/**
 * 跟随当前所有可选模型且已挂载作用域的活跃会话（含主视图、右栏侧聊与可继续子代理），
 * 对每个活跃会话调用 attach，离开或卸载时逐一释放。
 */
function followActiveSessions(
  sessions: Sessions,
  usable: (sessionId: string) => boolean,
  attach: (sessionId: string) => () => void,
): () => void {
  const attached = new Map<string, { readonly scope: unknown; readonly release: () => void }>();
  const sync = (): void => {
    const rows = Object.values(sessions.list.getSnapshot().byId);
    const activeScopes = new Map<string, unknown>();
    for (const row of rows) {
      if (!usable(row.id)) continue;
      const sessionScope = sessions.scope(row.id);
      if (sessionScope !== undefined) activeScopes.set(row.id, sessionScope);
    }
    for (const [id, entry] of attached) {
      if (!activeScopes.has(id) || activeScopes.get(id) !== entry.scope) {
        entry.release();
        attached.delete(id);
      }
    }
    for (const [id, sessionScope] of activeScopes) {
      if (!attached.has(id)) {
        attached.set(id, { scope: sessionScope, release: attach(id) });
      }
    }
  };
  const unsubscribe = sessions.list.subscribe(sync);
  sync();
  return () => {
    unsubscribe();
    for (const entry of attached.values()) entry.release();
    attached.clear();
  };
}

/** 只在本页主动切换模型时恢复，打开旧会话和接收其他窗口的变更不触发。 */
function trackEfforts(
  directory: ModelDirectory,
  providerDefaultLabel: () => string,
  ask: (route: ModelSelection) => () => void,
): () => void {
  const { store } = directory;
  const unmap = mapModelSelection(directory, selection => {
    const state = store.getSnapshot();
    if (sameRoute(state.current, selection)) return selection;
    const reasoning = reasoningOf(state, selection);
    // /model 传默认档，菜单省略强度。其他调用方明确指定的非默认档优先。
    if (!reasoning || (selection.reasoningEffort !== undefined && selection.reasoningEffort !== reasoning.defaultEffort)) {
      return selection;
    }
    const id = rememberedId(selection);
    if (id === null || id === PROVIDER_DEFAULT_ID) return selection;
    const entries = effortEntriesOf(state, selection, providerDefaultLabel);
    const saved = entries.find(entry => entry.id === id);
    return saved && entries.length > 1 ? withEffort(selection, saved.effort) : selection;
  });

  let previous = store.getSnapshot();
  let base = previous.current;
  let cancelAsk = (): void => {};
  const stop = store.subscribe(() => {
    const next = store.getSnapshot();
    const picked = previous.pending;
    previous = next;
    if (next.pending !== null) {
      if (!sameRoute(picked, next.pending)) base = next.current;
      cancelAsk();
      return;
    }
    // pending 只来自本页。宿主丢弃被新请求取代的结果，失败和重连不记忆。
    if (picked === null || next.status !== 'ready') return;
    const entries = effortEntriesOf(next, picked, providerDefaultLabel);
    const defaultEffort = reasoningOf(next, picked)?.defaultEffort;
    const effort = picked.reasoningEffort ?? defaultEffort;
    if (sameRoute(base, picked)) {
      // /model 重新确认当前模型时也会提交，不能用旧会话的值覆盖偏好。
      if (entries.length < 2 || effort === (base?.reasoningEffort ?? defaultEffort)) return;
      const entry = entries.find(candidate => candidate.effort === effort);
      if (entry) remember(picked, entry.id);
      return;
    }
    const id = rememberedId(picked);
    if (id === PROVIDER_DEFAULT_ID) return;
    const saved = entries.find(entry => entry.id === id);
    // 只在成功切换且目录里仍有该模型的强度信息时清除失效档位。
    if (id !== null && !saved && reasoningOf(next, picked)) remember(picked, null);
    if (entries.length < 2 || effort !== defaultEffort || (saved && saved.effort === effort)) return;
    cancelAsk = ask(picked);
  });
  return () => { stop(); cancelAsk(); unmap(); };
}

/** 等 React 提交后再执行：每帧检查一次，最多等几帧；返回取消函数供卸载清理。 */
function whenReady<T>(check: () => T | null, act: (value: T) => void, frames = 10): () => void {
  let frameId: number | undefined;
  let cancelled = false;
  const step = (remaining: number): void => {
    if (cancelled) return;
    const value = check();
    if (value !== null) {
      act(value);
    } else if (remaining > 0) {
      frameId = requestAnimationFrame(() => { step(remaining - 1); });
    }
  };
  step(frames);
  return () => {
    cancelled = true;
    if (frameId !== undefined) cancelAnimationFrame(frameId);
  };
}

function isFocusedModelTrigger(el: Element | null): el is HTMLButtonElement {
  return el instanceof HTMLButtonElement
    && el.matches('[aria-haspopup="menu"][data-selection-focus]')
    && el.querySelector('[data-model-id]') !== null;
}

/** 提交期间用户可能已经打开了另一个会话，不要在原会话抢焦点或点击另一栏的按钮。 */
function canPrompt(sessionId: string): boolean {
  const active = document.activeElement;
  const owner = active?.closest('[data-conversation-session]');
  if (owner) return owner.getAttribute('data-conversation-session') === sessionId;
  // 老版本没有会话容器；新版本只在焦点暂时回到页面本身且原会话仍可见时兜底。
  if (!document.querySelector('[data-conversation-session]')) return true;
  return active === document.body && document.querySelector(`[data-conversation-session="${CSS.escape(sessionId)}"]`) !== null;
}

/** 重新打开输入框模型菜单，进入它自带的“思考强度”二级页。 */
function openComposerEffortPane(trigger: HTMLButtonElement, current: () => boolean, onOpen: () => void): () => void {
  let cancelInner = (): void => {};
  const idle = (): HTMLButtonElement | null =>
    trigger.isConnected && document.activeElement === trigger && trigger.getAttribute('aria-expanded') === 'false'
      ? trigger
      : null;
  const cancelOuter = whenReady(idle, () => {
    if (!trigger.isConnected || !current()) return;
    trigger.click();
    cancelInner = whenReady(() => {
      if (!trigger.isConnected) return null;
      const menuId = trigger.getAttribute('aria-controls');
      const menu = menuId === null ? null : document.getElementById(menuId);
      // 根页第一行是“模型”，第二行是“思考强度”。新模型的强度可能晚一步才出现，
      // 这时第二行是其他插件加的行（如智能体团队），带 data-model-menu-pane，跳过它继续等。
      return menu?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([data-model-menu-pane])')[1] ?? null;
    }, (cell) => {
      if (!cell.isConnected || cell.disabled || !current()) return;
      cell.click();
      onOpen();
    });
  });
  return () => {
    cancelOuter();
    cancelInner();
  };
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const disposeZh = ctx.locale.register(NS, 'zh', ZH);
    const disposeEn = ctx.locale.register(NS, 'en', EN);
    return () => { disposeEn(); disposeZh(); };
  }, `${name}: copy`);
  const t = ctx.locale.bind(NS);
  const hostModelSelectionT = ctx.locale.bind('modelSelection');
  const hostModelT = ctx.locale.bind('model');
  const providerDefaultLabel = (): string => {
    const key = 'effort.providerDefault';
    const fromModelSelection = hostModelSelectionT(key);
    if (fromModelSelection !== key) return fromModelSelection;
    const fromModel = hostModelT(key);
    if (fromModel !== key) return fromModel;
    return t('providerDefault');
  };

  ctx.inject(['commandUi', 'modelDirectories', 'sessions'], (scope) => {
    const commandUi: CommandUi = scope.commandUi;
    const models = scope.modelDirectories;
    const sessions = scope.sessions;
    const usable = (sessionId: string): boolean => {
      const address = sessions.subagentAddress(sessionId);
      return address === undefined || address.mode === 'continuable';
    };

    const spec: PopupSelectSpec = {
      kind: 'popupSelect',
      searchLabels: () => ({ placeholder: t('search'), empty: t('empty'), noResults: t('noResults') }),
      options: async session => effortOptions(await models.directoryFor(session.sessionId).load(), providerDefaultLabel),
      onSelect: async (option, session) => {
        const directory = models.directoryFor(session.sessionId);
        const state = directory.store.getSnapshot();
        const current = state.current;
        if (current === null) throw new Error(t('noModel'));
        const entries = effortEntriesOf(state, current, providerDefaultLabel);
        const entry = entries.find(item => optionId(current, item) === option.id);
        if (state.pending !== null || !entry) throw new Error(t('staleOption'));
        // 在旧会话中用 /effort 确认当前档也算明确选择，不必向宿主重复提交。
        if (entry.effort === (current.reasoningEffort ?? reasoningOf(state, current)?.defaultEffort)) {
          if (entries.length > 1) remember(current, entry.id);
          return;
        }
        const result = await directory.select(withEffort(current, entry.effort));
        if (!result.ok) throw new Error(result.error.code === 'session/writer-held' ? t('sessionInUse') : result.error.message);
      },
    };

    scope.effect(() => commandUi.register({
      name: COMMAND,
      label: () => t('label'),
      description: () => t('description'),
      icon: IconThinkOutlineRegular,
      available: session => usable(session.sessionId),
      ui: spec,
    }), `${name}: /${COMMAND}`);

    const openPicker = (sessionId: string, onOpen: () => void): void => {
      const sessionScope = sessions.scope(sessionId);
      if (sessionScope === undefined) return;
      const popup = commandUi.popupFor(sessionScope) as PopupController;
      // 用户已经打开了别的选择框，不去抢。
      if (popup.state.getSnapshot().open) return;
      // 无草稿时 token 不匹配，选完后输入框保持原样。
      popup.open(COMMAND, spec, { sessionId }, { via: 'enter', token: `/${COMMAND}` });
      onOpen();
    };

    scope.effect(() => followActiveSessions(sessions, usable, (sessionId) => {
      const directory = models.directoryFor(sessionId);
      return trackEfforts(directory, providerDefaultLabel, route => {
        let cancelWait = (): void => {};
        let cancelPane = (): void => {};
        const current = (): boolean => {
          const state = directory.store.getSnapshot();
          return state.pending === null && sameRoute(state.current, route);
        };
        // 先记下默认档。按 Escape 或点选已勾选的档位时，宿主不会再提交选择。
        const onOpen = (): void => {
          if (rememberedId(route) === null) remember(route, PROVIDER_DEFAULT_ID);
        };
        // /model 的选择框在 onSelect 返回后的微任务里才关闭并把焦点还给输入框，
        // 推迟到下一个任务再打开，避免被它当成同一次选择收尾。
        const timer = setTimeout(() => {
          // 会话的当前选择可能比提交成功的通知稍晚到达。
          cancelWait = whenReady(() => current() ? route : null, () => {
            if (!canPrompt(sessionId)) return;
            const active = document.activeElement;
            if (isFocusedModelTrigger(active)) cancelPane = openComposerEffortPane(active, current, onOpen);
            else openPicker(sessionId, onOpen);
          });
        }, 0);
        return () => { clearTimeout(timer); cancelWait(); cancelPane(); };
      });
    }), `${name}: remember reasoning effort`);
  });
}
