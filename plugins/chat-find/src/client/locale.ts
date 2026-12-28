// Browser copy, registered under one locale namespace. zh and en are complete;
// other UI languages fall back to en through the locale service.

export const NS = 'chat-find';

const zh = {
  'command': '查找',
  'label': '查找',
  'placeholder': '查找',
  'none': '无结果',
  'previous': '上一个（Shift+Enter）',
  'next': '下一个（Enter）',
  'close': '关闭（Esc）',
  'older': '加载更早',
  'older.hint': '更早的消息还没加载，加载后才能搜到',
  'more': '加载更多',
  'more.hint': '文件还没读完，加载后才能搜到后面的内容',
  'refused': '这里暂不支持查找',
};

const en: Record<keyof typeof zh, string> = {
  'command': 'Find',
  'label': 'Find',
  'placeholder': 'Find',
  'none': 'No results',
  'previous': 'Previous match (Shift+Enter)',
  'next': 'Next match (Enter)',
  'close': 'Close (Esc)',
  'older': 'Load earlier',
  'older.hint': 'Earlier messages are not loaded yet; load them to search them too',
  'more': 'Load more',
  'more.hint': 'The rest of the file is not loaded yet; load it to search it too',
  'refused': 'Find is not available here',
};

export const dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>> = { zh, en };
