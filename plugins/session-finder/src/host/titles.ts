// Matches query terms against Session titles. Titles are short identifying
// text, so they get fuzzy matching (DSH's own TextSearchIndex, the rule the
// sidebar uses) plus pinyin initials for Chinese titles, e.g. `cjss` → 插件搜索.
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search';
import { pinyin } from 'pinyin-pro';
import { fold } from './text.ts';

export type TitleMatchKind = 'prefix' | 'substring' | 'fuzzy' | 'pinyin';

interface TitleRow {
  readonly id: string;
  readonly title: string;
  readonly folded: string;
  /** Initials of each Han run and of all runs joined, e.g. 调研插件搜索 → dycjss. */
  readonly initials: readonly string[];
}

const HAN_RUN = /\p{Script=Han}+/gu;
const LATIN_TERM = /^[a-z]{2,}$/;

function initialsOf(title: string): string[] {
  const runs = title.match(HAN_RUN) ?? [];
  if (runs.length === 0) return [];
  const perRun = runs.map(run => pinyin(run, { pattern: 'first', toneType: 'none', type: 'array' }).join('').toLowerCase());
  return perRun.length > 1 ? [...perRun, perRun.join('')] : perRun;
}

export class TitleMatcher {
  private version = -1;
  private rows: TitleRow[] = [];
  private fuzzy: TextSearchIndex<TitleRow> = new TextSearchIndex<TitleRow>([], () => ({}));
  private readonly initialsCache = new Map<string, string[]>();

  /**
   * Rebuild when the title set changed.
   * @param version - the corpus title version.
   * @param titles - Session id and title pairs of listed Sessions.
   */
  update(version: number, titles: Iterable<readonly [string, string]>): void {
    if (version === this.version) return;
    this.version = version;
    const rows: TitleRow[] = [];
    for (const [id, title] of titles) {
      if (title === '') continue;
      let initials = this.initialsCache.get(title);
      if (initials === undefined) {
        initials = initialsOf(title);
        this.initialsCache.set(title, initials);
      }
      rows.push({ id, title, folded: fold(title), initials });
    }
    this.rows = rows;
    this.fuzzy = this.fuzzy.update(rows, row => ({ fuzzy: [row.title] }));
  }

  /**
   * Classify how one folded term matches each title.
   * @param term - one folded query term without spaces.
   * @returns Session id → strongest match kind.
   */
  match(term: string): Map<string, TitleMatchKind> {
    const result = new Map<string, TitleMatchKind>();
    for (const row of this.rows) {
      const at = row.folded.indexOf(term);
      if (at === 0) result.set(row.id, 'prefix');
      else if (at > 0) result.set(row.id, 'substring');
      else if (LATIN_TERM.test(term) && row.initials.some(initials => initials.includes(term))) result.set(row.id, 'pinyin');
    }
    for (const row of this.fuzzy.search(term)) {
      if (!result.has(row.id)) result.set(row.id, 'fuzzy');
    }
    return result;
  }
}
