import type { ComponentType } from 'react';

// Minimal structural slice of the DSH client contracts this plugin uses
// (ui-session binding, ui-conversation input and user text, ui-input-trigger source).
export interface Observable<T> { getSnapshot(): T; subscribe(listener: () => void): () => void }

/** Revision-guarded span in the composer's detect coordinates. */
export interface TokenSpan { readonly start: number; readonly end: number; readonly draftRev: number }
export interface ReferenceInsert {
  readonly source: string;
  readonly ref: string;
  readonly label: string;
  readonly clipboardText: string;
}
/** One reference chip; offset and length are in the clipboard projection (`draft`). */
export interface Occurrence {
  readonly occurrenceId?: number;
  readonly source: string;
  readonly ref: string;
  readonly offset: number;
  readonly length: number;
  readonly clipboardText?: string;
}
export interface InputState {
  readonly draft: string;
  readonly draftRev: number;
  readonly phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending';
  readonly claim?: unknown;
  readonly occurrences: readonly Occurrence[];
}
export interface InputActions { captureInsertion(): TokenSpan; persistDraft?(): void }
/** Session-scope context; the scoped input events are its public mutation channel. */
export interface SessionScope {
  bail(thisArg: SessionScope, name: 'slash/input-insert-reference', request: { reference: ReferenceInsert; span: TokenSpan }): true | undefined;
  bail(thisArg: SessionScope, name: 'slash/input-insert-text', request: { text: string; span: TokenSpan }): true | undefined;
}
export interface Binding {
  key: string | undefined;
  ctx?: SessionScope;
  hooks: { input?: Observable<InputState | undefined> };
  props: { inputActions?: InputActions };
}

/** Reference-only input trigger source: it never offers menu candidates. */
export interface ReferenceSource {
  readonly trigger: '@';
  readonly name: string;
  readonly showGroupTitle: false;
  candidates(): Promise<readonly never[]>;
  onPick(): undefined;
  openReference(session: { readonly sessionId: string }, reference: { readonly ref: string }): boolean;
  readonly codec: { clipboardText(ref: string): string; serialize(ref: string, signal: AbortSignal): Promise<string> };
}

export interface UserTextCandidate<D> { id: string; start: number; end: number; data: D }
export interface UserTextRule<D> {
  readonly id: string;
  readonly order: number;
  match(text: string, from: number): UserTextCandidate<D> | undefined;
}
/** Props of a `conversation.user.text.node` renderer. */
export interface UserTextNodeProps<D> { node: { data: D }; raw: string; interactive: boolean }

export type Translate = (key: string, params?: Readonly<Record<string, string | number>>) => string;
export interface LocaleService extends Observable<{ readonly revision: number }> {
  register(ns: string, locale: string, dict: Readonly<Record<string, string>>): () => void;
  bind(ns: string): Translate;
}
/** Area-local text-selection callbacks passed to `conversation.chat.selection-actions` entries. */
export interface SelectionActionOwnerProps {
  readonly readText: () => string | null;
  readonly clearSelection: () => void;
  readonly dismiss: () => void;
}

type SlotName = 'conversation.input.left' | 'conversation.user.text.node' | 'conversation.chat.selection-actions';
export interface ClientContext {
  effect(factory: () => (() => void) | void, label?: string): unknown;
  locale: LocaleService;
  slots: {
    inject(name: SlotName, factory: () => (() => void)): () => void;
    register<P extends object>(definition: { name: 'conversation.input.left'; id: string; inject: (sessionId: string) => P }, component: ComponentType<P>): () => void;
    register<P extends object>(definition: { name: 'conversation.user.text.node'; key: string; priority: number }, component: ComponentType<P>): () => void;
    register<P extends object>(
      definition: { name: 'conversation.chat.selection-actions'; id: string; order?: number; locale?: string; inject: (sessionId: string) => P },
      component: ComponentType<P & SelectionActionOwnerProps & { t: Translate }>,
    ): () => void;
  };
  uiSession: { adapter: { current: Observable<Binding> } };
  uiConversation: { userText: { register<D>(rule: UserTextRule<D>): () => void } };
  inputTriggers: { registerSource(source: ReferenceSource): () => void };
}
