// 启动页正文：派生过程中占位，完成后在原位换成会话标签；失败时说明原因并可重试。
// 刷新或撤销恢复的启动页不会自动派生，由用户点按钮开始。
import { Button, PluginArtworkSubagent, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives';
import { useCallback, useEffect, useMemo, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { LocaleService, SessionsService, TabInfo, Translate } from './host.ts';
import { canForkSession, chatAddress, IDLE, type Launches, type LaunchState } from './side.ts';

export interface LauncherProps {
  readonly launches: Launches;
  readonly sessions: SessionsService;
  /** 启动页所在侧栏的会话，也就是要派生的主会话。 */
  readonly sessionId: string;
  readonly t: Translate;
  readonly locale: LocaleService;
  readonly useTabInfo?: () => TabInfo;
}

const ROOT: CSSProperties = {
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  height: '100%',
  padding: '32px 24px',
  textAlign: 'center',
  color: 'var(--dsw-alias-label-secondary)',
  fontSize: 'var(--dsh-content-font-size-secondary, 13px)',
  lineHeight: '20px',
};
const TITLE: CSSProperties = {
  color: 'var(--dsw-alias-label-primary)',
  font: 'var(--dsw-font-markdown-h4, 600 14px / 24px var(--dsw-font-family))',
};
const TEXT: CSSProperties = { maxWidth: 320, overflowWrap: 'anywhere' };

const noSubscribe = (): (() => void) => () => {};
const idle = (): LaunchState => IDLE;

/** 启动页的导航参数由打开方给出，结构不受检查，只取问题文本。 */
function promptOf(params: unknown): string {
  if (typeof params !== 'object' || params === null) return '';
  const { prompt } = params as { readonly prompt?: unknown };
  return typeof prompt === 'string' ? prompt.trim() : '';
}

function useLocaleRevision(locale: LocaleService): number {
  // 服务方法没有绑定 this，保留在语言服务上调用。
  const subscribe = useCallback((listener: () => void) => locale.subscribe(listener), [locale]);
  const revision = useCallback(() => locale.getSnapshot().revision, [locale]);
  return useSyncExternalStore(subscribe, revision);
}

function failureText(t: Translate, state: Extract<LaunchState, { kind: 'failed' }>): string {
  switch (state.reason) {
    case 'fork-unavailable':
      return t('error.fork-unavailable');
    case 'ineligible':
      return t('error.ineligible');
    case 'create':
      return t('error.create', { detail: state.detail });
    case 'prompt':
      return t('error.prompt', { detail: state.detail });
  }
}

export function LauncherBody({ launches, sessions, sessionId, t, locale, useTabInfo }: LauncherProps): ReactNode {
  useLocaleRevision(locale);
  const canFork = useSyncExternalStore(
    useCallback((listener: () => void) => sessions.list.subscribe(listener), [sessions]),
    useCallback(() => canForkSession(sessions, sessionId), [sessions, sessionId]),
  );
  const tab = useTabInfo?.().tab;
  const tabId = tab?.id;
  const signal = tab?.signal;
  const launch = useMemo(
    () => (tabId === undefined || signal === undefined ? undefined : launches.of(tabId, sessionId, signal)),
    [launches, tabId, sessionId, signal],
  );
  const state = useSyncExternalStore(launch?.subscribe ?? noSubscribe, launch?.getSnapshot ?? idle);
  // 由 `/side` 或引导页卡片打开时立即开始；子智能体/侧边会话禁止派生；恢复出来的页面（revision 为 0）等用户点击。
  const revision = tab?.navigation.revision ?? 0;
  const params = tab?.navigation.params;
  useEffect(() => {
    if (launch !== undefined && revision > 0 && canFork) launch.start(promptOf(params));
  }, [launch, revision, params, canFork]);
  // 会话就绪后在原位换成会话标签；本标签随之关闭，正文卸载。
  const actions = tab?.actions;
  useEffect(() => {
    if (launch === undefined || actions === undefined || state.kind !== 'ready') return;
    const address = chatAddress(state.sessionId);
    launch.handOver(() => { actions.openResource(address, { replaceTab: true }); });
  }, [launch, state, actions]);
  if (launch === undefined) return null;
  if (!canFork || (state.kind === 'failed' && state.reason === 'ineligible')) {
    return (
      <div style={ROOT} role="alert">
        <PluginArtworkSubagent size={40} />
        <div style={TEXT}>{t('error.ineligible')}</div>
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div style={ROOT} role="alert">
        <PluginArtworkSubagent size={40} />
        <div style={TEXT}>{failureText(t, state)}</div>
        <Button variant="outline" size="sm" onClick={() => { launch.retry(); }}>{t('launch.retry')}</Button>
      </div>
    );
  }
  if (state.kind === 'idle' && revision === 0) {
    return (
      <div style={ROOT}>
        <PluginArtworkSubagent size={40} />
        <div style={TITLE}>{t('launch.title')}</div>
        <div style={TEXT}>{t('launch.description')}</div>
        <Button variant="primary" size="sm" onClick={() => { launch.start(''); }}>{t('launch.start')}</Button>
      </div>
    );
  }
  return (
    <div style={ROOT} role="status">
      <TextShimmer active>{t('launch.running')}</TextShimmer>
    </div>
  );
}
