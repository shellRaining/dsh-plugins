// 预览区：会话记录本身复用宿主的 conversation.content Factory 渲染，
// 已归档会话的输入框由 ArchivedComposer 接管。
import { useState, type ComponentType, type ReactNode } from 'react';
import type {
  ConversationSnapshot, RenderFactorySlot, RenderSlot, SelectorHook, SessionListState, SessionSnapshot, Translate,
} from './host.ts';
import { UnarchiveIcon } from './icons.tsx';

/** 页面与输入框接管共用的操作结果，只含普通数据。 */
export type ActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'active' }
  | { readonly ok: false; readonly reason: 'failed'; readonly message: string };

function ChatOnlyView({ renderSlot }: { readonly renderSlot: RenderSlot }) {
  return <>{renderSlot('conversation.session', { view: 'chat' })}</>;
}

const VIEWS: Readonly<Record<string, ComponentType<{ readonly renderSlot: RenderSlot }>>> = { views: ChatOnlyView };

export interface PreviewConversationInjected {
  readonly openWorkspace: (workspaceId: string, beforeOpen?: (sessionId: string) => void) => Promise<void>;
}

export interface PreviewConversationProps extends PreviewConversationInjected {
  readonly sessionId: string;
  readonly useSession: SelectorHook<SessionSnapshot>;
  readonly useConversation?: SelectorHook<ConversationSnapshot> | undefined;
  readonly useSessions: SelectorHook<SessionListState>;
  readonly renderFactorySlot: RenderFactorySlot;
}

/**
 * 在 SessionProvider 里渲染一次嵌入式会话，只显示聊天视图。
 * 阶段判断与宿主右栏的子会话标签页一致。
 */
export function PreviewConversation(props: PreviewConversationProps) {
  const { sessionId, useSession, useConversation, useSessions, renderFactorySlot, openWorkspace } = props;
  const session = useSession(snapshot => snapshot);
  const activeTargets = useConversation?.(snapshot => snapshot.activeTargets.size) ?? 0;
  const summaryBlank = useSessions(state => state.byId[sessionId]?.blank);
  const active = activeTargets > 0 || (!session.blank && !session.awaitingFirstTurn) || session.running;
  const shellPhase = active ? 'active' : session.promptAttempted ? 'engaging' : 'blank';
  const settling = shellPhase === 'blank' && session.openState === 'loading' && summaryBlank !== true;
  const hero = shellPhase === 'blank' && (session.openState === 'open' || summaryBlank === true);
  const phase = settling ? 'settling' : hero ? 'hero' : 'active';
  return renderFactorySlot(
    'conversation.content',
    { variant: 'embedded', phase, hero, onWorkspaceSelected: openWorkspace },
    { slots: VIEWS },
  );
}

export interface ArchivedComposerInjected {
  readonly unarchive: (sessionId: string) => Promise<ActionResult>;
}

export interface ArchivedComposerProps extends ArchivedComposerInjected {
  readonly matched: { readonly sessionId: string };
  readonly t: Translate;
}

/**
 * 已归档会话的输入框位置：一句说明和“取消归档”。这是已归档会话唯一的操作入口。
 * 取消归档后预览按新状态重新挂载，这里换回正常输入框，可以接着对话。
 */
export function ArchivedComposer({ matched, t, unarchive }: ArchivedComposerProps): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const restore = (): void => {
    setBusy(true);
    setError(undefined);
    void unarchive(matched.sessionId).then((result) => {
      setBusy(false);
      if (!result.ok) setError(t('notice.failed', { message: result.reason === 'failed' ? result.message : result.reason }));
    });
  };
  return (
    <div className="shp-composer" role="status" data-session-history-composer="">
      <span className={error === undefined ? 'shp-composer-text' : 'shp-composer-text shp-error-text'}>
        {error ?? t('composer.title')}
      </span>
      <button type="button" className="shp-button shp-primary" disabled={busy} onClick={restore}>
        <UnarchiveIcon size={14} />
        {busy ? t('composer.restoring') : t('composer.restore')}
      </button>
    </div>
  );
}
