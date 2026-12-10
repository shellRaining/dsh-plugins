// Host Config: the only place that decides what the user can tune. Volatile
// fields change in place (the settings page writes them without restarting the
// plugin); the Host reads them per search, the browser half reads its own.
import z from '@deepseek-ai/schemastery';
import type { FragmentSource } from '../shared/protocol.ts';

export const Config = z.object({
  cacheDir: z.string().required(false)
    .description('Directory for the derived per-Session index cache; omitted keeps the index in memory only.'),
  includeAssistant: z.boolean().default(true).volatile(),
  includeThinking: z.boolean().default(false).volatile(),
  includeTools: z.boolean().default(false).volatile(),
  includeTasks: z.boolean().default(false).volatile(),
  includeSubagents: z.boolean().default(false).volatile(),
  includeArchived: z.boolean().default(true).volatile(),
  maxResults: z.natural().min(5).max(100).default(30).volatile(),
  rescanSeconds: z.natural().min(10).max(3600).default(60)
    .description('How often the Host looks for Sessions changed by other DSH processes.'),
});

interface Volatile<T> {
  get(): T | undefined;
}

/** The validated row config as the Loader hands it to `apply`. */
export interface HostConfig {
  readonly cacheDir?: string | undefined;
  readonly includeAssistant: Volatile<boolean>;
  readonly includeThinking: Volatile<boolean>;
  readonly includeTools: Volatile<boolean>;
  readonly includeTasks: Volatile<boolean>;
  readonly includeSubagents: Volatile<boolean>;
  readonly includeArchived: Volatile<boolean>;
  readonly maxResults: Volatile<number>;
  readonly rescanSeconds: number;
}

/**
 * The fragment sources currently enabled. The user's own messages are always
 * searched; every other source follows its switch.
 * @param config - the live row config.
 * @returns enabled sources in a stable order.
 */
export function enabledSources(config: HostConfig): FragmentSource[] {
  const sources: FragmentSource[] = ['first', 'user'];
  if (config.includeAssistant.get() !== false) sources.push('assistant');
  if (config.includeThinking.get() === true) sources.push('thinking');
  if (config.includeTools.get() === true) sources.push('tool');
  if (config.includeTasks.get() === true) sources.push('task');
  if (config.includeSubagents.get() === true) sources.push('subagent');
  return sources;
}

export function maxResults(config: HostConfig): number {
  return config.maxResults.get() ?? 30;
}
