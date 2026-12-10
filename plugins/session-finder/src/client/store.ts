// A minimal observable value: the palette's open state, shared by the shortcut
// (apply world) and the overlay component (rendered through the inject hooks).
import type { Observable } from './host.ts';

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

export interface FinderState {
  readonly open: boolean;
  /** Increments on every opening, so the palette resets its query. */
  readonly session: number;
}
