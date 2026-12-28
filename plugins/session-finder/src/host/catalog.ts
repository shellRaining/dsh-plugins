// What the full-text index does not know about Sessions: which ones the user
// sees, their current titles and workspaces, when they were last used, and
// where each turn starts. All of it comes from Session headers and DSH's
// projection checkpoints, so nothing here opens a log.
import { basename } from 'node:path';
import { fold } from './text.ts';
import type { HostContext, OutlineEntry, ProjectionKey, ProjectionValues, SessionHeader } from './types.ts';

/** Listing stats every log file, so searches while typing share one listing. */
const MAX_AGE_MS = 5000;

export interface SessionEntry {
  readonly id: string;
  readonly title: string;
  readonly createdAt: number;
  /** The user's latest prompt, or the creation time before the first one. */
  readonly lastActivity: number;
  readonly workspace: string;
  /** Folded workspace name. */
  readonly workspaceName: string;
  /** Folded workspace name and directories, for `@` filters. */
  readonly places: string;
}

export interface Catalog {
  /** Sessions the user sees in the sidebar, blank ones left out. */
  readonly entries: ReadonlyMap<string, SessionEntry>;
  /** Parent of every subagent and side conversation. */
  readonly parents: ReadonlyMap<string, string>;
}

/** Subagent children and side conversations: the origins the DSH Session list hides. */
function joinsParent(header: SessionHeader): boolean {
  return header.origin === 'subagent' || header.origin === 'side';
}

/** The listed Session a hidden one descends from; undefined when its ancestry is gone. */
export function rootOf(catalog: Catalog, id: string): string | undefined {
  let current: string | undefined = id;
  for (let depth = 0; current !== undefined && depth < 16; depth++) {
    const parent = catalog.parents.get(current);
    if (parent === undefined) return catalog.entries.has(current) ? current : undefined;
    current = parent;
  }
  return undefined;
}

export class CatalogReader {
  private headers = new Map<string, SessionHeader>();
  private cached: { readonly at: number; readonly value: Promise<Catalog> } | undefined;

  constructor(private readonly ctx: HostContext) {}

  read(): Promise<Catalog> {
    const now = Date.now();
    if (this.cached !== undefined && now - this.cached.at < MAX_AGE_MS) return this.cached.value;
    const value = this.load();
    const cached = { at: now, value };
    this.cached = cached;
    value.catch(() => { if (this.cached === cached) this.cached = undefined; });
    return value;
  }

  /** The Session's turns in order; empty when DSH has no checkpoint of it. */
  outline(id: string): readonly OutlineEntry[] {
    const header = this.headers.get(id);
    return header === undefined ? [] : this.projections(header, ['turnOutline']).turnOutline ?? [];
  }

  private async load(): Promise<Catalog> {
    const headers = new Map((await this.ctx.sessionQuery.listSessions()).map(({ header }) => [header.id, header]));
    this.headers = headers;
    const placeOf = this.places();
    const entries = new Map<string, SessionEntry>();
    const parents = new Map<string, string>();
    for (const header of headers.values()) {
      if (joinsParent(header)) {
        if (header.parentSession !== undefined) parents.set(header.id, header.parentSession);
        continue;
      }
      // Like the sidebar: a Session without a directory belongs to no workspace and is not listed.
      if ((header.cwd ?? '') === '') continue;
      const { title, sessionListMetadata: metadata } = this.projections(header, ['title', 'sessionListMetadata']);
      if (metadata?.blank === true) continue;
      entries.set(header.id, {
        id: header.id,
        title: title ?? '',
        createdAt: header.createdAt,
        lastActivity: Math.max(header.createdAt, metadata?.lastPromptAt ?? 0),
        ...placeOf(header),
      });
    }
    return { entries, parents };
  }

  private projections(header: SessionHeader, keys: readonly ProjectionKey[]): ProjectionValues {
    const live = this.ctx.sessions.get(header.id);
    if (live !== undefined) {
      const snapshot = this.ctx.sessionProjections.getProjections(live, keys);
      if (!('error' in snapshot)) return snapshot.values;
    }
    const projections = this.ctx.sessionProjections;
    return projections.getProjectionsFromCache(header, keys)?.values
      // A checkpoint from before a log format upgrade still knows the title; its event numbers may have moved.
      ?? (keys.includes('title') ? projections.getProjectionsFromCache(header, ['title'], { acceptLowerFormatVersion: true })?.values : undefined)
      ?? {};
  }

  private places(): (header: SessionHeader) => Pick<SessionEntry, 'workspace' | 'workspaceName' | 'places'> {
    const registry = this.ctx.get('workspaceRegistry');
    const bySession = new Map<string, { readonly title: string; readonly directory: string }>();
    for (const workspace of registry?.list() ?? []) {
      const environment = workspace.defaultEnvironmentId;
      const directory = environment === undefined ? '' : registry?.environments.mainDirectory(environment) ?? '';
      for (const id of workspace.sessionIds) bySession.set(id, { title: workspace.title, directory });
    }
    return (header) => {
      const cwd = header.cwd ?? '';
      const known = bySession.get(header.id);
      const workspace = known?.title ?? (basename(cwd) || cwd);
      return { workspace, workspaceName: fold(workspace), places: fold(`${workspace}\n${cwd}\n${known?.directory ?? ''}`) };
    };
  }
}
