// Browser copy, registered under one locale namespace. zh and en are complete;
// other UI languages fall back to en through the locale service.

export const NS = 'chat-find';

const zh = {
  'command': '在会话中查找',
  'label': '在会话中查找',
  'placeholder': '查找',
  'none': '无结果',
  'previous': '上一个（Shift+Enter）',
  'next': '下一个（Enter）',
  'close': '关闭（Esc）',
  'older': '加载更早',
  'older.hint': '更早的消息还没加载，加载后才能搜到',
};

const en: Record<keyof typeof zh, string> = {
  'command': 'Find in conversation',
  'label': 'Find in conversation',
  'placeholder': 'Find',
  'none': 'No results',
  'previous': 'Previous match (Shift+Enter)',
  'next': 'Next match (Enter)',
  'close': 'Close (Esc)',
  'older': 'Load earlier',
  'older.hint': 'Earlier messages are not loaded yet; load them to search them too',
};

export const dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>> = { zh, en };
