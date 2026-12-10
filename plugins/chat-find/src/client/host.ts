// The slice of the DSH browser runtime this plugin uses, checked against the
// 0.2.3-alpha.2 sources. Structural only: no Harness client package is
// imported at runtime except ui-primitives, which the module table provides.
import type { ComponentType } from 'react';

export type Translate = (key: string, params?: Readonly<Record<string, string | number>>) => string;

export interface Observable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** Selector hook the renderer binds for an observable (standard seats and inject `hooks`). */
export type SelectorHook<T> = <S>(selector: (snapshot: T) => S) => S;

export interface LocaleService {
  register(ns: string, locale: string, dict: Readonly<Record<string, string>>): () => void;
  bind(ns: string): Translate;
}

export interface SlotsService {
  inject(name: string, callback: () => unknown): () => void;
  register<P>(definition: Readonly<Record<string, unknown>>, component: ComponentType<P>): () => void;
}

export type ShortcutModifier = 'primary' | 'alt' | 'shift';
export type ShortcutProfile = 'desktop:macos' | 'desktop:windows' | 'desktop:linux' | 'web:macos' | 'web:windows' | 'web:linux';

/** Input owner at the moment a binding fires. */
export interface ShortcutContext {
  readonly region: 'page' | 'editable' | 'terminal';
  /** `data-shortcut-modal` of the topmost modal layer, `other` for an unnamed one, null without one. */
  readonly modal: string | null;
}

export type ShortcutResolution =
  | { readonly status: 'handled'; run(): void }
  | { readonly status: 'blocked'; readonly reason: string }
  | { readonly status: 'pass' };

export interface ShortcutsService {
  register(command: {
    readonly id: string;
    readonly label: () => string;
    readonly aliases: readonly string[];
    readonly defaults: Readonly<Partial<Record<ShortcutProfile, { readonly code: string; readonly modifiers: readonly ShortcutModifier[] }>>>;
    readonly regions: readonly ('page' | 'editable' | 'terminal')[];
    readonly modals: readonly string[];
    resolve(context: ShortcutContext): ShortcutResolution;
  }): () => void;
}

/** The fields of a Client Session snapshot this plugin reads. */
export interface SessionSnapshot {
  /** Older history exists beyond the loaded window. */
  readonly hasMore: boolean;
  /** An older page is being fetched. */
  readonly loadingOlder: boolean;
}

/** `SessionFace` from the session controller: the Session object plus its snapshot. */
export interface SessionFace {
  getSnapshot(): SessionSnapshot;
  /** Fetch and publish one older history page. */
  loadOlder(): Promise<void>;
}

export interface SessionsService {
  /** Borrow a Session the page already holds; undefined when none is retained. */
  binding(id: string): { readonly session: SessionFace } | undefined;
}

/** The main panel shown in the centre column; null while it shows the conversation. */
export interface PanelInfo {
  readonly activePanelId: string | null;
}

export interface Scope {
  effect(factory: () => (() => void) | void, label?: string): void;
}

export interface ClientContext extends Scope {
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  readonly shortcuts: ShortcutsService;
  readonly sessions: SessionsService;
}
