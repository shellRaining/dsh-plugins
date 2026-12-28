// 纯数据推导：把会话列表和工作区快照整理成页面要显示的分组与行。
import type { SessionListState, SessionSummary, WorkspaceSnapshot } from './host.ts';

export type StatusFilter = 'all' | 'active' | 'archived';

/** `all`、`ws:<工作区 ID>`、`dir:<目录>` 或 `none`。 */
export type GroupKey = string;

export const ALL_GROUP: GroupKey = 'all';
export const NONE_GROUP: GroupKey = 'none';

/** 宿主首次使用时创建的工作区目录名，界面上显示为本地化的“默认工作区”。 */
const DEFAULT_WORKSPACE_TITLE = 'default-workspace';

export interface Group {
  readonly key: GroupKey;
  readonly kind: 'all' | 'workspace' | 'directory' | 'none';
  /** 工作区的存储标题或目录名；`all` 与 `none` 为空，由界面本地化。 */
  readonly title: string;
  readonly path: string | undefined;
  /** 按最近更新倒序。 */
  readonly sessionIds: readonly string[];
  readonly archived: number;
  readonly lastActivity: number;
}

export interface Catalog {
  readonly all: Group;
  /** 侧栏里登记的工作区。 */
  readonly workspaces: readonly Group[];
  /** 不属于任何登记工作区的会话，按运行目录归类。 */
  readonly others: readonly Group[];
  readonly byKey: ReadonlyMap<GroupKey, Group>;
  readonly groupOf: ReadonlyMap<string, GroupKey>;
  readonly archived: ReadonlySet<string>;
  readonly pinned: ReadonlySet<string>;
}

export interface Row {
  readonly id: string;
  readonly summary: SessionSummary;
  readonly archived: boolean;
  readonly pinned: boolean;
  readonly groupKey: GroupKey;
  /** 宿主全文检索给出的对话片段。 */
  readonly snippet: string | undefined;
}

function trimPath(path: string): string {
  return path.length > 1 ? path.replace(/[\\/]+$/, '') : path;
}

export function baseName(path: string): string {
  const trimmed = trimPath(path);
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index < 0 || index === trimmed.length - 1 ? trimmed : trimmed.slice(index + 1);
}

export function workspaceTitle(title: string, defaultName: string): string {
  return title === DEFAULT_WORKSPACE_TITLE ? defaultName : title;
}

/** 侧栏同样隐藏子代理会话、侧边对话（来源为 `side`）和未发送过消息的空白会话。 */
function listed(summary: SessionSummary | undefined): summary is SessionSummary {
  return summary !== undefined && !summary.blank && summary.origin !== 'subagent' && summary.origin !== 'side';
}

function byRecency(sessions: SessionListState): (a: string, b: string) => number {
  return (a, b) => {
    const delta = (sessions.byId[b]?.updatedAt ?? 0) - (sessions.byId[a]?.updatedAt ?? 0);
    return delta !== 0 ? delta : a < b ? -1 : a > b ? 1 : 0;
  };
}

function group(
  key: GroupKey,
  kind: Group['kind'],
  title: string,
  path: string | undefined,
  ids: string[],
  sessions: SessionListState,
  archived: ReadonlySet<string>,
  fallbackActivity: number,
): Group {
  ids.sort(byRecency(sessions));
  const first = ids[0];
  return {
    key,
    kind,
    title,
    path,
    sessionIds: ids,
    archived: ids.reduce((count, id) => count + (archived.has(id) ? 1 : 0), 0),
    lastActivity: first === undefined ? fallbackActivity : (sessions.byId[first]?.updatedAt ?? fallbackActivity),
  };
}

const newestFirst = (a: Group, b: Group): number => b.lastActivity - a.lastActivity;

/**
 * 归类全部会话：先按工作区的登记成员归入；剩下的会话若运行目录正是某个工作区的目录，
 * 且只有这一个工作区从该目录开始，也算进该工作区，其余按目录归为“其他目录”，没有目录的归入“无目录”。
 */
export function buildCatalog(sessions: SessionListState, workspaces: WorkspaceSnapshot): Catalog {
  const archived = new Set(workspaces.archivedSessionIds);
  const pinned = new Set(workspaces.pinnedSessionIds);
  const visible = sessions.ids.filter(id => listed(sessions.byId[id]));
  const visibleSet = new Set(visible);
  const groupOf = new Map<string, GroupKey>();
  const members = new Map<GroupKey, string[]>();
  const add = (key: GroupKey, id: string): void => {
    groupOf.set(id, key);
    const list = members.get(key);
    if (list === undefined) members.set(key, [id]);
    else list.push(id);
  };

  // DSH 0.4 起几个工作区可以共用一个主目录，这时目录说明不了归属，值记为 undefined。
  const byPath = new Map<string, GroupKey | undefined>();
  for (const workspace of workspaces.items) {
    const key = `ws:${workspace.workspaceId}`;
    members.set(key, []);
    const path = trimPath(workspace.path);
    byPath.set(path, byPath.has(path) ? undefined : key);
    for (const id of workspace.sessionIds) {
      if (visibleSet.has(id) && !groupOf.has(id)) add(key, id);
    }
  }
  for (const id of visible) {
    if (groupOf.has(id)) continue;
    const cwd = sessions.byId[id]?.cwd;
    if (cwd === undefined || cwd === '') add(NONE_GROUP, id);
    else add(byPath.get(trimPath(cwd)) ?? `dir:${trimPath(cwd)}`, id);
  }

  const registered = workspaces.items.map(workspace => group(
    `ws:${workspace.workspaceId}`, 'workspace', workspace.title, workspace.path,
    members.get(`ws:${workspace.workspaceId}`) ?? [], sessions, archived,
    Date.parse(workspace.updatedAt) || Date.parse(workspace.createdAt) || 0,
  )).sort(newestFirst);
  const others: Group[] = [];
  for (const [key, ids] of members) {
    if (!key.startsWith('dir:')) continue;
    const path = key.slice(4);
    others.push(group(key, 'directory', baseName(path), path, ids, sessions, archived, 0));
  }
  others.sort(newestFirst);
  const loose = members.get(NONE_GROUP);
  if (loose !== undefined) others.push(group(NONE_GROUP, 'none', '', undefined, loose, sessions, archived, 0));

  const all = group(ALL_GROUP, 'all', '', undefined, [...visible], sessions, archived, 0);
  const byKey = new Map<GroupKey, Group>([[ALL_GROUP, all]]);
  for (const entry of [...registered, ...others]) byKey.set(entry.key, entry);
  return { all, workspaces: registered, others, byKey, groupOf, archived, pinned };
}

/** 忽略大小写、全半角和变音符号。 */
export function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function terms(query: string): readonly string[] {
  return normalize(query).split(/\s+/).filter(term => term !== '');
}

export function matchesAll(haystack: string, needles: readonly string[]): boolean {
  const text = normalize(haystack);
  return needles.every(term => text.includes(term));
}

export function statusMatches(status: StatusFilter, archived: boolean): boolean {
  return status === 'all' || (status === 'archived') === archived;
}

/**
 * 选中分组里按状态和搜索词筛出的行。标题、ID、工作区名或目录匹配全部搜索词即命中；
 * `contentHits` 是宿主全文检索命中的会话，同样计入并带上片段。
 */
export function filterRows(
  catalog: Catalog,
  sessions: SessionListState,
  groupKey: GroupKey,
  status: StatusFilter,
  query: string,
  groupLabel: (key: GroupKey) => string,
  untitled: string,
  contentHits: ReadonlyMap<string, string>,
): readonly Row[] {
  const scope = catalog.byKey.get(groupKey) ?? catalog.all;
  const needles = terms(query);
  const rows: Row[] = [];
  for (const id of scope.sessionIds) {
    const summary = sessions.byId[id];
    if (summary === undefined) continue;
    const archived = catalog.archived.has(id);
    if (!statusMatches(status, archived)) continue;
    const key = catalog.groupOf.get(id) ?? NONE_GROUP;
    const snippet = contentHits.get(id);
    if (needles.length > 0 && snippet === undefined) {
      const haystack = [summary.title ?? untitled, id, groupLabel(key), summary.cwd ?? ''].join('\n');
      if (!matchesAll(haystack, needles)) continue;
    }
    rows.push({ id, summary, archived, pinned: catalog.pinned.has(id) && !archived, groupKey: key, snippet });
  }
  return rows;
}

export function statusCounts(group: Group): Readonly<Record<StatusFilter, number>> {
  return { all: group.sessionIds.length, active: group.sessionIds.length - group.archived, archived: group.archived };
}
