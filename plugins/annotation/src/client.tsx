import { createRoot } from 'react-dom/client';
import { Controller } from './controller.ts';
import type { ClientContext } from './host.ts';
import { Card, ComposerStatus, SelectionAction } from './view.tsx';
import { SentAnnotationChip } from './bubble.tsx';
import { CHIP_SOURCE, annotationRule } from './composer.ts';
import { STYLE } from './styles.ts';

export const name = 'dsh-local-annotation';
export const inject = ['uiSession', 'uiConversation', 'slots', 'inputTriggers', 'locale'];

const ZH_COPY = {
  'selection.annotate': '批注',
  'selection.annotateTitle': '批注所选文字',
} as const;
const EN_COPY: Readonly<Record<keyof typeof ZH_COPY, string>> = {
  'selection.annotate': 'Annotate',
  'selection.annotateTitle': 'Annotate selected text',
};

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const disposeZh = ctx.locale.register(name, 'zh', ZH_COPY);
    const disposeEn = ctx.locale.register(name, 'en', EN_COPY);
    return () => { disposeEn(); disposeZh(); };
  }, `${name}: locale`);
  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.plugin = name;
    style.textContent = STYLE;
    document.head.append(style);
    const host = document.createElement('div');
    host.dataset.localAnnotationCard = '';
    host.hidden = true;
    document.body.append(host);
    let controller: Controller | undefined;
    let root: ReturnType<typeof createRoot> | undefined;
    let disposeSource: (() => void) | undefined;
    let disposeStatus: (() => void) | undefined;
    let disposeSelectionAction: (() => void) | undefined;
    const dispose = () => {
      disposeSelectionAction?.();
      disposeStatus?.();
      disposeSource?.();
      root?.unmount();
      controller?.dispose();
      host.remove();
      style.remove();
    };
    try {
      controller = new Controller(ctx, host);
      // Register the chip serializer before any chip can be inserted.
      disposeSource = ctx.inputTriggers.registerSource(controller.source);
      root = createRoot(host);
      root.render(<Card controller={controller} />);
      const active = controller;
      disposeStatus = ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left', id: name,
        inject: (sessionId: string) => ({ controller: active, sessionId }),
      }, ComposerStatus));
      disposeSelectionAction = ctx.slots.inject('conversation.chat.selection-actions', () => {
        active.setNativeSelectionReady(true);
        const unregister = ctx.slots.register({
          name: 'conversation.chat.selection-actions',
          id: name,
          order: 50,
          locale: name,
          inject: (sessionId: string) => ({ controller: active, sessionId }),
        }, SelectionAction);
        return () => {
          active.setNativeSelectionReady(false);
          unregister();
        };
      });
      return dispose;
    } catch (error) { dispose(); throw error; }
  }, `${name}: inline annotation card`);
  // Sent blocks render as chips in user messages and queue rows; the model still receives the text.
  ctx.effect(() => ctx.uiConversation.userText.register(annotationRule), `${name}: sent annotation rule`);
  ctx.effect(() => ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
    name: 'conversation.user.text.node', key: CHIP_SOURCE, priority: 100,
  }, SentAnnotationChip)), `${name}: sent annotation chip`);
}
