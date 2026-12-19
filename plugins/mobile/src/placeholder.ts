import { PHONE_QUERY } from './host.ts';

// 手机上把输入框的占位文字换成短的。宿主的默认文字"发消息或创建任务, / 调用指令, @ 文件或对话"在窄屏上太挤。
// 走宿主的 conversation.input.placeholder 插槽：选择器返回 null 时宿主照常显示自己的文字。
// 排队消息时宿主不经过这个插槽，"Cmd/Ctrl+Enter 插话"的提示不受影响。

const NS = 'dsh-mobile';

const DICTIONARIES = {
  zh: {
    'placeholder.default': '发消息…',
    'placeholder.plan': '描述你的任务以生成计划',
  },
  en: {
    'placeholder.default': 'Message…',
    'placeholder.plan': 'Describe your task to generate a plan',
  },
} as const satisfies Record<string, Readonly<Record<string, string>>>;

type Key = keyof typeof DICTIONARIES.zh;

interface LocaleService {
  register(ns: string, locale: string, dict: Readonly<Record<string, string>>): () => void;
}

interface SlotsService {
  inject(name: string, callback: () => () => void): () => void;
  register(definition: Readonly<Record<string, unknown>>, component: (props: PlaceholderProps) => string): () => void;
}

export interface PlaceholderContext {
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  effect(factory: () => () => void, label: string): void;
}

/** 插槽渲染时传入的标准属性中本插件用到的部分。 */
interface PlaceholderProps {
  t(key: Key): string;
  useProjection(key: 'plan', select: (value: unknown) => boolean): boolean;
}

/** 与宿主输入框判断计划模式的写法相同：切换尚未生效（pending）时取 active 的反面。 */
function planActive(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { active, pending } = value as { active?: unknown; pending?: unknown };
  return pending ? !active : Boolean(active);
}

function ShortPlaceholder(props: PlaceholderProps): string {
  return props.t(props.useProjection('plan', planActive) ? 'placeholder.plan' : 'placeholder.default');
}

export function registerPlaceholder(ctx: PlaceholderContext): void {
  for (const [language, dict] of Object.entries(DICTIONARIES)) {
    ctx.effect(() => ctx.locale.register(NS, language, dict), `mobile: ${language} copy`);
  }
  const phone = matchMedia(PHONE_QUERY);
  ctx.effect(() => ctx.slots.inject('conversation.input.placeholder', () => ctx.slots.register({
    name: 'conversation.input.placeholder',
    id: 'mobile-short-placeholder',
    locale: NS,
    select: () => (phone.matches ? true : null),
  }, ShortPlaceholder)), 'mobile: short composer placeholder');
}
