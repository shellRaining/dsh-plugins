// Turns raw Session log events into searchable fragments. Knows the log
// vocabulary and nothing else: no I/O, no configuration, no ranking. Every
// source is extracted; which sources are searched is decided by the corpus.
import type { FragmentSource } from '../shared/protocol.ts';
import type { LogEvent } from './types.ts';

export interface Fragment {
  readonly source: FragmentSource;
  readonly seq: number;
  readonly turn: number | null;
  readonly time: number;
  readonly text: string;
}

/** Per-Session fold state carried across incremental reads; plain JSON so it can be cached. */
export interface ExtractState {
  turn: number | null;
  promptSeen: boolean;
  title: string;
  /** Time of the latest message the user typed; 0 before the first one. */
  lastPrompt: number;
  /** Task texts already emitted, so a todo list rewritten on every status change is indexed once. */
  tasks: string[];
}

export function initialState(): ExtractState {
  return { turn: null, promptSeen: false, title: '', lastPrompt: 0, tasks: [] };
}

/** Tool argument fields a person can recognize; long payloads such as file contents are left out. */
const TOOL_FIELDS = ['description', 'command', 'file_path', 'path', 'pattern', 'query', 'queries', 'url', 'objective', 'prompt'];
const TOOL_FIELD_MAX = 300;

type Json = Readonly<Record<string, unknown>>;

function record(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : undefined;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function textBlocks(content: unknown): string[] {
  const texts: string[] = [];
  for (const block of list(content)) {
    const b = record(block);
    const text = b?.type === 'text' ? str(b.text) : undefined;
    if (text !== undefined) texts.push(text);
  }
  return texts;
}

function toolSummary(name: string, rawArguments: unknown): string {
  const parts = [name];
  let args: Json | undefined;
  try {
    args = typeof rawArguments === 'string' ? record(JSON.parse(rawArguments)) : undefined;
  } catch {
    // Streaming can leave truncated JSON in an interrupted call; the tool name still identifies it.
    args = undefined;
  }
  for (const field of TOOL_FIELDS) {
    const value = args?.[field];
    const text = typeof value === 'string' ? value
      : Array.isArray(value) ? value.filter(item => typeof item === 'string').join(' ') : '';
    if (text !== '') parts.push(text.slice(0, TOOL_FIELD_MAX));
  }
  return parts.join(' · ');
}

/**
 * Fold events into fragments, advancing `state` in place.
 * @param state - the Session's fold state; updated with titles, turns and prompt times.
 * @param events - consecutive log events in seq order.
 * @param inheritedEventCount - events below this seq belong to the fork parent; their content is skipped,
 *   their titles and turn numbers still apply.
 * @returns new fragments in log order.
 */
export function extractEvents(state: ExtractState, events: readonly LogEvent[], inheritedEventCount: number): Fragment[] {
  const out: Fragment[] = [];
  const push = (source: FragmentSource, event: LogEvent, text: string): void => {
    out.push({ source, seq: event.seq, turn: state.turn, time: event.time, text });
  };
  for (const event of events) {
    const data = record(event.data);
    if (event.type === 'turn/start') {
      const turn = data?.turn;
      state.turn = typeof turn === 'number' ? turn : state.turn;
      continue;
    }
    if (event.type === 'session/title') {
      state.title = str(data?.title) ?? state.title;
      continue;
    }
    if (event.seq < inheritedEventCount || data === undefined) continue;
    switch (event.type) {
      case 'user/message': {
        const kind = record(data.source)?.kind;
        if (kind === 'user') {
          for (const text of textBlocks(data.content)) push(state.promptSeen ? 'user' : 'first', event, text);
          state.promptSeen = true;
          state.lastPrompt = Math.max(state.lastPrompt, event.time);
        } else if (kind === 'agent-message' || kind === 'subagent-settled' || kind === 'subagent-report') {
          for (const text of textBlocks(data.content)) push('subagent', event, text);
        }
        break;
      }
      case 'assistant/message': {
        const turn = data.turn;
        if (typeof turn === 'number') state.turn = turn;
        for (const block of list(record(data.message)?.content)) {
          const b = record(block);
          if (b === undefined) continue;
          if (b.type === 'text') {
            const text = str(b.text);
            if (text !== undefined) push('assistant', event, text);
          } else if (b.type === 'reasoning') {
            const text = str(b.text);
            if (text !== undefined) push('thinking', event, text);
          } else if (b.type === 'tool-call') {
            const name = str(b.name);
            if (name !== undefined) push('tool', event, toolSummary(name, b.arguments));
          }
        }
        break;
      }
      case 'todo/write': {
        for (const item of list(data.todos)) {
          const text = str(record(item)?.content);
          if (text === undefined || state.tasks.includes(text)) continue;
          state.tasks.push(text);
          push('task', event, text);
        }
        break;
      }
      case 'goal/change': {
        const objective = str(record(data.goal)?.objective);
        if (objective !== undefined && !state.tasks.includes(objective)) {
          state.tasks.push(objective);
          push('task', event, objective);
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}
