// The slice of the DSH browser runtime this plugin uses, checked against the
// 0.3.0-rc.5 and 0.4.0-rc.1 sources. Structural only: no Harness client package is
// imported at runtime except ui-primitives, which the module table provides.
import type { SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives';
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

export interface WorkspaceSnapshot {
  readonly archivedSessionIds: readonly string[];
}

export interface WorkspacesService {
  readonly list: Observable<WorkspaceSnapshot>;
}

export interface UiWorkspaceService {
  openSession(target: string): void;
  unarchiveSession(sessionId: string): Promise<void>;
}

export interface SessionSnapshot {
  readonly openState: 'cold' | 'loading' | 'open' | 'error';
  readonly hasMore?: boolean;
  readonly loadingOlder?: boolean;
  readonly historyLoadStatus?: 'idle' | 'loading' | 'pendingConsumption' | 'error';
}

export interface SessionFace extends Observable<SessionSnapshot> {
  loadThrough?(seq: number): Promise<void>;
  loadOlder?(options?: { readonly deferConsumption?: boolean }): Promise<void>;
  consumeOlder?(): boolean;
}

export interface SessionBinding {
  readonly sessionId: string;
  readonly session: SessionFace;
}

export interface SessionsService {
  binding(sessionId: string): SessionBinding | undefined;
}

export type ShortcutModifier = 'primary' | 'alt' | 'shift';
export type ShortcutProfile = 'desktop:macos' | 'desktop:windows' | 'desktop:linux' | 'web:macos' | 'web:windows' | 'web:linux';
export type ShortcutResolution = { readonly status: 'handled'; run(): void } | { readonly status: 'blocked'; readonly reason: string };

export interface ShortcutsService {
  register(command: {
    readonly id: string;
    readonly label: () => string;
    readonly aliases: readonly string[];
    readonly defaults: Readonly<Partial<Record<ShortcutProfile, { readonly code: string; readonly modifiers: readonly ShortcutModifier[] }>>>;
    readonly regions: readonly ('page' | 'editable' | 'terminal')[];
    readonly modals: readonly string[];
    resolve(context: unknown): ShortcutResolution;
  }): () => void;
}

export interface PluginNavigation {
  openBundle(packageName: string): void;
}

/** A Host Config field the browser half receives in place (declared `.volatile()` on the Host). */
export interface Volatile<T> {
  get(): T | undefined;
}

export interface SyncedConfig {
  readonly includeArchived?: Volatile<boolean>;
  readonly maxResults?: Volatile<number>;
}

/** The settings form of one Host entry, shared by every editor of it (`ctx.configForms.get`). */
export interface ConfigForms {
  get(entryId: string): SettingsFormScope<Record<string, unknown>>;
}

export interface Scope {
  effect(factory: () => (() => void) | void, label?: string): void;
}

export interface ClientContext extends Scope {
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  readonly workspaces: WorkspacesService;
  readonly uiWorkspace: UiWorkspaceService;
  readonly sessions: SessionsService;
  readonly shortcuts: ShortcutsService;
  readonly configForms: ConfigForms;
  get(name: 'pluginNavigation'): PluginNavigation | undefined;
}
