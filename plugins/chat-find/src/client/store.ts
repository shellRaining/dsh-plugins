// A minimal observable value: the bar's open state, shared by the shortcut
// (apply world) and the overlay component (rendered through the inject hooks).
import type { Observable } from './host.ts';
import type { Place } from './panes.ts';

export class ValueStore<T> implements Observable<T> {
  private readonly listeners = new Set<() => void>();

  constructor(private value: T) {}

  getSnapshot = (): T => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  set(value: T): void {
    if (Object.is(value, this.value)) return;
    this.value = value;
    for (const listener of [...this.listeners]) listener();
  }
}

export interface FindState {
  readonly open: boolean;
  readonly place: Place;
  /** Increments on every open request, so an open bar takes focus again. */
  readonly request: number;
  /** Selected page text to search for, captured when the request was made. */
  readonly seed: string | null;
  /** Set while telling the user that a pane cannot be searched; a new object per request. */
  readonly refused: { readonly place: Place } | null;
}
