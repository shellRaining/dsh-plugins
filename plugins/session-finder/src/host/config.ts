// Host Config: the only place that decides what the user can tune. Every field
// is volatile: the settings page changes it in place, and the Host reads it
// per search.
import z from '@deepseek-ai/schemastery';
import type { SearchField } from './types.ts';

export const Config = z.object({
  includeAssistant: z.boolean().default(true).volatile(),
  includeThinking: z.boolean().default(true).volatile(),
  includeTools: z.boolean().default(true).volatile(),
  includeSubagents: z.boolean().default(false).volatile(),
  includeArchived: z.boolean().default(true).volatile(),
  maxResults: z.natural().min(5).max(100).default(30).volatile(),
});

interface Volatile<T> {
  get(): T | undefined;
}

/** The validated row config as the Loader hands it to `apply`. */
export interface HostConfig {
  readonly includeAssistant: Volatile<boolean>;
  readonly includeThinking: Volatile<boolean>;
  readonly includeTools: Volatile<boolean>;
  readonly includeSubagents: Volatile<boolean>;
  readonly includeArchived: Volatile<boolean>;
  readonly maxResults: Volatile<number>;
}

/** What one search looks at, read from the live config when it starts. */
export interface SearchSettings {
  /** Message fields to search; titles are always searched. */
  readonly fields: readonly SearchField[];
  readonly subagents: boolean;
  readonly archived: boolean;
  readonly maxResults: number;
}

export function readSettings(config: HostConfig): SearchSettings {
  const fields: SearchField[] = ['prompt'];
  if (config.includeAssistant.get() !== false) fields.push('response');
  if (config.includeThinking.get() !== false) fields.push('thinking');
  // Tool output is only indexed when DSH's own index is configured to; otherwise the field is ignored.
  if (config.includeTools.get() !== false) fields.push('tool-call', 'tool-result');
  return {
    fields,
    subagents: config.includeSubagents.get() === true,
    archived: config.includeArchived.get() !== false,
    maxResults: config.maxResults.get() ?? 30,
  };
}
