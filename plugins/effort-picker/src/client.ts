// `/effort`：在当前模型公布的思考强度之间选择。
// 本页面刚把会话切到另一个模型时，接着让用户用键盘选强度：
// 来自 /model 就弹出 /effort 选择框；来自输入框的模型菜单，就回到那个菜单的“思考强度”二级页。
import { IconThinkOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { keepComposerCaret } from './caret.ts';
import type {
  ClientContext, CommandUi, ModelDirectories, ModelDirectoryState, ModelSelection,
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
  description: '切换当前模型的思考强度',
  search: '搜索思考强度',
  empty: '当前模型没有可选的思考强度',
  noResults: '没有匹配的思考强度',
  noModel: '还没有选择模型',
  sessionInUse: '会话正被其他正在运行的 DSH 占用，退出后重试',
  providerDefault: '默认',
};
const EN: typeof ZH = {
  label: 'Reasoning effort',
  description: 'Change the reasoning effort of the current model',
  search: 'Search efforts',
  empty: 'The current model has no reasoning efforts',
  noResults: 'No matching effort',
  noModel: 'No model is selected',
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

function effortOptions(state: ModelDirectoryState, providerDefaultLabel: () => string): SelectOption[] {
  const current = state.current;
  if (current === null) return [];
  const reasoning = reasoningOf(state, current);
  const active = current.reasoningEffort ?? reasoning?.defaultEffort;
  return effortEntriesOf(state, current, providerDefaultLabel).map(entry => ({
    id: entry.id,
    label: entry.label,
    ...entry.detail === undefined ? {} : { detail: entry.detail },
    ...entry.effort === active ? { active: true } : {},
  }));
}

function decodeEffortOptionId(optionId: string): string | undefined {
  if (optionId === PROVIDER_DEFAULT_ID) return undefined;
  return optionId.startsWith(EFFORT_ID_PREFIX) ? optionId.slice(EFFORT_ID_PREFIX.length) : optionId;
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
      const retained = Object.values(row.retainedBy).some(count => (count ?? 0) > 0);
      if (sessionScope !== undefined && (retained || sessionScope !== undefined)) {
        activeScopes.set(row.id, sessionScope);
      }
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

/**
 * 本页面的一次选择成功且换了模型时调用 onSwitch。
 * `pending` 只记录本页面发起的选择，其他窗口或宿主改动不会触发。
 */
function watchModelSwitch(
  directories: ModelDirectories,
  sessionId: string,
  providerDefaultLabel: () => string,
  onSwitch: () => void,
): () => void {
  const store = directories.directoryFor(sessionId).store;
  let previous = store.getSnapshot();
  // 选择开始时的模型，用于判断这次选择是否换了模型。
  let base = previous.current;
  return store.subscribe(() => {
    const next = store.getSnapshot();
    const picked = previous.pending;
    if (picked === null && next.pending !== null) base = next.current;
    previous = next;
    if (picked === null || next.pending !== null || next.status !== 'ready' || sameRoute(base, picked)) return;
    if (effortEntriesOf(next, picked, providerDefaultLabel).length > 1) onSwitch();
  });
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

/**
 * 刚在输入框模型菜单里选完模型时，按钮带有 `data-selection-focus`。
 * 优先在该会话自己的 `[data-conversation-session]` 容器内查找，防止主栏与右栏串栏；
 * 仅当页面上找不到该会话容器且全局只有一个模型菜单触发器时才回退到全局唯一触发器。
 */
function composerMenuTrigger(sessionId: string): HTMLButtonElement | null {
  const selector = `[data-conversation-session="${CSS.escape(sessionId)}"]`;
  const containers = document.querySelectorAll<HTMLElement>(selector);
  if (containers.length > 0) {
    const active = document.activeElement;
    if (isFocusedModelTrigger(active)) {
      for (const container of containers) {
        if (container.contains(active)) return active;
      }
    }
    for (const container of containers) {
      for (const candidate of container.querySelectorAll('button[aria-haspopup="menu"][data-selection-focus]')) {
        if (isFocusedModelTrigger(candidate)) return candidate;
      }
    }
    return null;
  }
  const allTriggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
  ).filter(button => button.querySelector('[data-model-id]') !== null);
  const only = allTriggers.length === 1 ? (allTriggers[0] ?? null) : null;
  return isFocusedModelTrigger(only) ? only : null;
}

/** 重新打开输入框模型菜单，进入它自带的“思考强度”二级页。 */
function openComposerEffortPane(trigger: HTMLButtonElement): () => void {
  let cancelInner = (): void => {};
  const idle = (): HTMLButtonElement | null =>
    trigger.isConnected && document.activeElement === trigger && trigger.getAttribute('aria-expanded') === 'false'
      ? trigger
      : null;
  const cancelOuter = whenReady(idle, () => {
    if (!trigger.isConnected) return;
    trigger.click();
    cancelInner = whenReady(() => {
      if (!trigger.isConnected) return null;
      const menuId = trigger.getAttribute('aria-controls');
      const menu = menuId === null ? null : document.getElementById(menuId);
      // 根页第一行是“模型”，第二行是“思考强度”。
      return menu?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')[1] ?? null;
    }, (cell) => {
      if (cell.isConnected) cell.click();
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

  ctx.effect(() => keepComposerCaret(document), `${name}: keep composer caret`);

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
        const current = directory.store.getSnapshot().current;
        if (current === null) throw new Error(t('noModel'));
        const reasoningEffort = decodeEffortOptionId(option.id);
        const result = await directory.select({
          provider: current.provider,
          model: current.model,
          ...reasoningEffort === undefined ? {} : { reasoningEffort },
        });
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

    const openPicker = (sessionId: string): void => {
      const sessionScope = sessions.scope(sessionId);
      if (sessionScope === undefined) return;
      const popup = commandUi.popupFor(sessionScope) as PopupController;
      // 用户已经打开了别的选择框，不去抢。
      if (popup.state.getSnapshot().open) return;
      // 无草稿时 token 不匹配，选完后输入框保持原样。
      popup.open(COMMAND, spec, { sessionId }, { via: 'enter', token: `/${COMMAND}` });
    };

    scope.effect(() => followActiveSessions(sessions, usable, (sessionId) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let cancelPane = (): void => {};
      const stop = watchModelSwitch(models, sessionId, providerDefaultLabel, () => {
        clearTimeout(timer);
        cancelPane();
        // /model 的选择框在 onSelect 返回后的微任务里才关闭并把焦点还给输入框，
        // 推迟到下一个任务再打开，避免被它当成同一次选择收尾。
        timer = setTimeout(() => {
          const trigger = composerMenuTrigger(sessionId);
          if (trigger === null) openPicker(sessionId);
          else cancelPane = openComposerEffortPane(trigger);
        }, 0);
      });
      return () => {
        clearTimeout(timer);
        cancelPane();
        stop();
      };
    }), `${name}: ask after model switch`);
  });
}
