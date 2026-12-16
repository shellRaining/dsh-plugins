// Disk cache of extracted fragments, one JSON file per Session. The cache is
// derived data: a missing, unreadable or outdated file only costs a re-read of
// that Session's log. Writes are atomic so a crash never leaves a torn file.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FragmentSource } from '../shared/protocol.ts';
import type { ExtractState, Fragment } from './extract.ts';

/** Bump when extraction rules, log format (e.g. V3 → V4 synthetic turn/end seqs) or file layout change; older files are ignored. */
const CACHE_VERSION = 2;

export interface CachedSession {
  readonly id: string;
  readonly cwd: string;
  readonly createdAt: number;
  readonly parent: string | null;
  readonly subagent: boolean;
  readonly sourcesKey: string;
  readonly revision: string | null;
  readonly watermark: number;
  readonly state: ExtractState;
  readonly fragments: readonly Fragment[];
}

type PackedFragment = [FragmentSource, number, number | null, number, string];

interface CacheFile extends Omit<CachedSession, 'fragments'> {
  readonly v: number;
  readonly fragments: readonly PackedFragment[];
}

function fileName(id: string): string {
  return `${encodeURIComponent(id)}.json`;
}

export class SessionCache {
  private ready: Promise<void> | undefined;

  constructor(private readonly dir: string) {}

  private ensureDir(): Promise<void> {
    this.ready ??= mkdir(this.dir, { recursive: true, mode: 0o700 }).then(() => undefined);
    return this.ready;
  }

  /** Ids of every cached Session. */
  async ids(): Promise<string[]> {
    try {
      const names = await readdir(this.dir);
      return names.filter(name => name.endsWith('.json')).map(name => decodeURIComponent(name.slice(0, -5)));
    } catch {
      // No cache directory yet: nothing has been cached.
      return [];
    }
  }

  /**
   * Read one Session's cache.
   * @returns the cached Session, or undefined when absent, unreadable or written by another cache version.
   */
  async load(id: string): Promise<CachedSession | undefined> {
    let file: CacheFile;
    try {
      file = JSON.parse(await readFile(join(this.dir, fileName(id)), 'utf8')) as CacheFile;
    } catch {
      // Absent or corrupt cache file: the caller re-reads the log.
      return undefined;
    }
    if (file.v !== CACHE_VERSION || file.id !== id || !Array.isArray(file.fragments)) return undefined;
    const { v: _version, fragments, ...rest } = file;
    return {
      ...rest,
      fragments: fragments.map(([source, seq, turn, time, text]) => ({ source, seq, turn, time, text })),
    };
  }

  async save(session: CachedSession): Promise<void> {
    await this.ensureDir();
    const { fragments, ...rest } = session;
    const file: CacheFile = {
      v: CACHE_VERSION,
      ...rest,
      fragments: fragments.map(f => [f.source, f.seq, f.turn, f.time, f.text]),
    };
    const target = join(this.dir, fileName(session.id));
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(file), { mode: 0o600 });
    await rename(temporary, target);
  }

  async remove(id: string): Promise<void> {
    await rm(join(this.dir, fileName(id)), { force: true });
  }
}
