// Reads the query language: plain words (all must match), "quoted phrases",
// a|b alternatives, !word exclusions, @workspace filters and time words such
// as 上周, 11月, 近7天, 2026-11-02 or 11-01..11-15. Pure: the caller supplies
// "now", so the same text always means the same query at the same moment.
import type { QuerySummary, TimeRange } from '../shared/protocol.ts';
import { fold } from './text.ts';

export interface ParsedQuery {
  /** Each group is a list of folded alternatives; every group must match. */
  readonly groups: readonly (readonly string[])[];
  readonly excluded: readonly string[];
  readonly workspaces: readonly string[];
  readonly time: TimeRange | null;
  readonly summary: QuerySummary;
}

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(t: number, days: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function monthStart(year: number, month: number): number {
  return new Date(year, month, 1).getTime();
}

function startOfWeek(now: number): number {
  const day = startOfDay(now);
  const weekday = (new Date(day).getDay() + 6) % 7; // Monday = 0
  return addDays(day, -weekday);
}

interface Span {
  readonly from: number;
  readonly to: number;
}

/** Most recent past occurrence of month/day (1-based month); the current year when not in the future. */
function recentDay(now: number, month: number, day: number): Span | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const year = new Date(now).getFullYear();
  let from = new Date(year, month - 1, day).getTime();
  if (from > now) from = new Date(year - 1, month - 1, day).getTime();
  return { from, to: addDays(from, 1) };
}

function recentMonth(now: number, month: number): Span | null {
  if (month < 1 || month > 12) return null;
  const year = new Date(now).getFullYear();
  let from = monthStart(year, month - 1);
  if (from > now) from = monthStart(year - 1, month - 1);
  return { from, to: monthStart(new Date(from).getFullYear(), month) };
}

const RELATIVE: ReadonlyArray<readonly [RegExp, (now: number, match: RegExpExecArray) => Span | null]> = [
  [/^(今天|today)/, now => ({ from: startOfDay(now), to: addDays(startOfDay(now), 1) })],
  [/^(昨天|yesterday)/, now => ({ from: addDays(startOfDay(now), -1), to: startOfDay(now) })],
  [/^前天/, now => ({ from: addDays(startOfDay(now), -2), to: addDays(startOfDay(now), -1) })],
  [/^(本周|这周|这个星期|this-week)/, now => ({ from: startOfWeek(now), to: addDays(startOfWeek(now), 7) })],
  [/^(上周|上个星期|last-week)/, now => ({ from: addDays(startOfWeek(now), -7), to: startOfWeek(now) })],
  [/^(本月|这个月|this-month)/, now => {
    const d = new Date(now);
    return { from: monthStart(d.getFullYear(), d.getMonth()), to: monthStart(d.getFullYear(), d.getMonth() + 1) };
  }],
  [/^(上个月|上月|last-month)/, now => {
    const d = new Date(now);
    return { from: monthStart(d.getFullYear(), d.getMonth() - 1), to: monthStart(d.getFullYear(), d.getMonth()) };
  }],
  [/^(今年|this-year)/, now => {
    const y = new Date(now).getFullYear();
    return { from: monthStart(y, 0), to: monthStart(y + 1, 0) };
  }],
  [/^(去年|last-year)/, now => {
    const y = new Date(now).getFullYear();
    return { from: monthStart(y - 1, 0), to: monthStart(y, 0) };
  }],
  [/^(?:最近|近)(\d{1,3})(?:天|日)|^(\d{1,3})(?:天内|日内)|^(\d{1,3})d$/, (now, m) => {
    const days = Number(m[1] ?? m[2] ?? m[3]);
    return days > 0 ? { from: addDays(startOfDay(now), 1 - days), to: addDays(startOfDay(now), 1) } : null;
  }],
  [/^(?:最近|近)(\d{1,2})(?:周|个星期)/, (now, m) => {
    const weeks = Number(m[1]);
    return weeks > 0 ? { from: addDays(startOfDay(now), 1 - weeks * 7), to: addDays(startOfDay(now), 1) } : null;
  }],
];

/** One absolute date or month, without a range. */
function absolute(text: string, now: number): Span | null {
  let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?$/.exec(text);
  if (m) {
    const from = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    return { from, to: addDays(from, 1) };
  }
  m = /^(\d{4})[-/.年](\d{1,2})月?$/.exec(text);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    return month >= 1 && month <= 12 ? { from: monthStart(year, month - 1), to: monthStart(year, month) } : null;
  }
  // No '.' here: 1.5 or 0.2 are far more often version numbers than dates.
  m = /^(\d{1,2})[-/月](\d{1,2})[日号]?$/.exec(text);
  if (m) return recentDay(now, Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})月(?:份)?$/.exec(text);
  if (m) return recentMonth(now, Number(m[1]));
  return null;
}

/**
 * Read one token as a time expression.
 * @returns the span and how many leading characters it used, or null when the token is not a time.
 */
function timeToken(token: string, now: number): { span: Span; length: number } | null {
  const range = /^(.+?)(?:\.\.|~|～|到|至)(.+)$/.exec(token);
  if (range?.[1] !== undefined && range[2] !== undefined) {
    const a = absolute(range[1], now);
    const b = absolute(range[2], now);
    if (a !== null && b !== null && a.from <= b.to) return { span: { from: a.from, to: b.to }, length: token.length };
  }
  const whole = absolute(token, now);
  if (whole !== null) return { span: whole, length: token.length };
  for (const [pattern, read] of RELATIVE) {
    const m = pattern.exec(token);
    if (m === null) continue;
    const span = read(now, m);
    if (span !== null) return { span, length: m[0].length };
  }
  // A leading month or date glued to Chinese words, e.g. 11月的插件 or 11月3日讨论.
  const lead = /^(\d{1,2}月\d{1,2}[日号]|\d{1,2}月(?:份)?)/.exec(token);
  if (lead?.[1] !== undefined) {
    const span = absolute(lead[1], now);
    if (span !== null) return { span, length: lead[1].length };
  }
  return null;
}

function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const pattern = /"([^"]*)"|“([^”]*)”|(\S+)/g;
  for (const m of text.matchAll(pattern)) {
    const phrase = m[1] ?? m[2];
    if (phrase !== undefined) {
      if (phrase.trim() !== '') tokens.push(`"${phrase.trim()}`);
    } else if (m[3] !== undefined) {
      tokens.push(m[3]);
    }
  }
  return tokens;
}

/** Drop leading Chinese particles left after a time word, e.g. 上周的插件 → 插件. */
function trimParticles(word: string): string {
  return word.replace(/^[的里在时候时]+/, '');
}

/**
 * Parse the palette's query text.
 * @param text - the raw text the user typed.
 * @param now - current time in Unix epoch milliseconds.
 * @returns term groups, filters and a display summary.
 */
export function parseQuery(text: string, now: number): ParsedQuery {
  const groups: string[][] = [];
  const excluded: string[] = [];
  const workspaces: string[] = [];
  const shownTerms: string[] = [];
  const shownExcluded: string[] = [];
  let time: TimeRange | null = null;

  for (const raw of tokenize(text.normalize('NFKC'))) {
    if (raw.startsWith('"')) {
      const phrase = raw.slice(1);
      groups.push([fold(phrase)]);
      shownTerms.push(phrase);
      continue;
    }
    if (raw.length > 1 && (raw.startsWith('!') || raw.startsWith('！'))) {
      excluded.push(fold(raw.slice(1)));
      shownExcluded.push(raw.slice(1));
      continue;
    }
    if (raw.length > 1 && (raw.startsWith('@') || raw.startsWith('＠'))) {
      workspaces.push(fold(raw.slice(1)));
      continue;
    }
    let rest = raw;
    const when = timeToken(raw, now);
    if (when !== null) {
      time = { from: when.span.from, to: when.span.to, label: raw.slice(0, when.length) };
      rest = trimParticles(raw.slice(when.length));
      if (rest === '') continue;
    }
    const alternatives = rest.split(/[|｜]/).map(part => part.trim()).filter(part => part !== '');
    if (alternatives.length === 0) continue;
    groups.push(alternatives.map(fold));
    shownTerms.push(alternatives.join(' | '));
  }

  return {
    groups,
    excluded,
    workspaces,
    time,
    summary: { terms: shownTerms, excluded: shownExcluded, workspaces, time },
  };
}
