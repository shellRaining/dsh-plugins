// 界面文案。内置中文和英文，其他语言由 DSH 的语言服务回退到英文。
export const LOCALE_NS = 'dsh-side-chat';

export const ZH = {
  'tab.title': '侧边会话',
  'guide.title': '侧边会话',
  'guide.description': '派生当前会话，在侧栏接着聊，关闭标签即归档',
  'launch.title': '侧边会话',
  'launch.description': '派生当前会话已完成的部分，在侧栏里接着聊，不进入主会话列表；关闭标签时自动归档。',
  'launch.start': '派生侧边会话',
  'launch.running': '正在派生侧边会话…',
  'launch.retry': '重试',
  'error.fork-unavailable': '当前会话还没有完成的轮次，暂时无法派生',
  'error.ineligible': '子智能体或侧边会话不能再派生侧边会话',
  'error.create': '创建侧边会话失败：{detail}',
  'error.prompt': '侧边会话已创建，但问题没有发出：{detail}',
  'command.side.label': '侧边会话',
  'command.side.description': '派生当前会话并在右侧栏打开，可直接带上问题',
  'command.btw.label': '顺便问',
  'command.btw.description': '在派生的侧边会话里提问，不打断主会话',
  'command.hint': '[问题]',
  'command.unavailable': '当前会话没有显示在主栏，无法打开侧边会话',
  'command.blank': '当前会话还没有对话，无法派生侧边会话',
  'command.attachments': '侧边会话命令不支持附件',
} as const;

export type LocaleKey = keyof typeof ZH;

export const EN: Readonly<Record<LocaleKey, string>> = {
  'tab.title': 'Side chat',
  'guide.title': 'Side chat',
  'guide.description': 'Fork this session and continue in the sidebar; closing the tab archives it',
  'launch.title': 'Side chat',
  'launch.description': 'Fork the completed part of this session and continue in the sidebar without cluttering the session list; closing the tab archives it.',
  'launch.start': 'Fork a side chat',
  'launch.running': 'Forking a side chat…',
  'launch.retry': 'Retry',
  'error.fork-unavailable': 'This session has no completed turn to fork yet',
  'error.ineligible': 'Subagent and side sessions cannot fork a side chat',
  'error.create': 'Could not create the side chat: {detail}',
  'error.prompt': 'The side chat was created, but the question was not sent: {detail}',
  'command.side.label': 'Side chat',
  'command.side.description': 'Fork this session into the right sidebar, optionally with a question',
  'command.btw.label': 'By the way',
  'command.btw.description': 'Ask in a forked side chat without interrupting the main session',
  'command.hint': '[question]',
  'command.unavailable': 'This session is not on screen; cannot open a side chat',
  'command.blank': 'This session has no conversation yet; cannot fork a side chat',
  'command.attachments': 'Side chat commands do not accept attachments',
};
