import type { ComponentType, ReactNode } from 'react';

/** Structural subset of the DSH client slot API consumed by this plugin. */
export interface MarkProps { size?: number | undefined }
export interface HeroFrameProps { children?: ReactNode | undefined }
export interface ClientContext {
  effect(factory: () => () => void, label?: string): void;
  slots: {
    inject(name: string, factory: () => (() => void)): () => void;
    register<P extends object>(
      definition: { name: string; id?: string; priority: number },
      component: ComponentType<P>,
    ): () => void;
  };
}
