import { promises as fsp, readFileSync, writeFileSync } from 'fs';
import * as path from 'path';

/** Where the optional hooks append what they receive, one JSON object per line. */
export const EVENTS_FILE = path.join('claude-session-status', 'events.jsonl');
/** One write per event, so lines of sessions writing at once do not mix. */
export const HOOK_COMMAND = 'f="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/claude-session-status/events.jsonl"; mkdir -p "${f%/*}" && awk 1 >> "$f"';
export const HOOK_EVENTS = ['Stop', 'SubagentStart', 'SubagentStop'];
const MAX_BYTES = 1024 * 1024;

export interface Background {
  /** Shell commands, monitors and other tasks. */
  tasks: number;
  agents: number;
  /** One line per task or subagent, for the tooltip. */
  labels: string[];
}

interface Task {
  type: string;
  label: string;
}

interface ReportedTask {
  id?: string;
  type?: string;
  description?: string;
  command?: string;
  agent_type?: string;
}

interface HookEvent {
  session_id?: string;
  hook_event_name?: string;
  agent_id?: string;
  agent_type?: string;
  /** Only work still in flight. */
  background_tasks?: ReportedTask[];
}

/**
 * What each session runs in the background, as its hooks last reported.
 * Stop and SubagentStop carry the whole list; SubagentStart and SubagentStop also add or drop one subagent.
 */
export function readEvents(text: string): Map<string, Map<string, Task>> {
  const sessions = new Map<string, Map<string, Task>>();
  for (const line of text.split('\n')) {
    const event = parseLine(line);
    if (!event?.session_id) continue;
    let running = sessions.get(event.session_id) ?? new Map<string, Task>();
    if (Array.isArray(event.background_tasks)) {
      running = new Map(event.background_tasks.flatMap((task) => (task.id ? [[task.id, toTask(task)]] : [])));
    }
    if (event.hook_event_name === 'SubagentStart' && event.agent_id) {
      running.set(event.agent_id, toTask({ type: 'subagent', agent_type: event.agent_type }));
    }
    if (event.hook_event_name === 'SubagentStop' && event.agent_id) running.delete(event.agent_id);
    sessions.set(event.session_id, running);
  }
  return sessions;
}

function toTask(task: ReportedTask): Task {
  const type = task.type ?? 'task';
  if (type === 'subagent') {
    const label = task.agent_type && task.description ? `${task.agent_type}: ${task.description}` : (task.description ?? task.agent_type);
    return { type, label: label ?? 'subagent' };
  }
  return { type, label: task.command ?? task.description ?? type };
}

export function countBackground(running: Map<string, Task>): Background {
  const tasks = [...running.values()];
  const agents = tasks.filter((task) => task.type === 'subagent').length;
  return { tasks: tasks.length - agents, agents, labels: tasks.map((task) => task.label) };
}

/** Reads the events file, if the hooks are on, and keeps it small by rewriting only each live session's last list. */
export function readEventsFile(file: string, live: Set<string>): Map<string, Background> | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const sessions = readEvents(text);
  if (text.length > MAX_BYTES) compact(file, sessions, live);
  const counts = new Map<string, Background>();
  for (const [id, running] of sessions) counts.set(id, countBackground(running));
  return counts;
}

function compact(file: string, sessions: Map<string, Map<string, Task>>, live: Set<string>): void {
  const lines = [...sessions]
    .filter(([id]) => live.has(id))
    .map(([id, running]) =>
      JSON.stringify({
        session_id: id,
        hook_event_name: 'Stop',
        background_tasks: [...running].map(([id, task]) => ({ id, type: task.type, description: task.label })),
      }),
    );
  try {
    writeFileSync(file, lines.map((line) => line + '\n').join(''));
  } catch {
    // a hook may hold the file; try again next time
  }
}

function parseLine(line: string): HookEvent | undefined {
  if (!line.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === 'object' && parsed !== null ? (parsed as HookEvent) : undefined;
  } catch {
    return undefined;
  }
}

interface HookCommand {
  command?: string;
  [key: string]: unknown;
}

export interface HookGroup {
  hooks?: HookCommand[];
  [key: string]: unknown;
}

/** Claude Code's settings.json. */
export interface Settings {
  hooks?: Record<string, HookGroup[]>;
  [key: string]: unknown;
}

/** Undefined when the file can't be changed safely. */
export function parseSettings(text: string): Settings | undefined {
  try {
    const settings: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return undefined;
    const hooks = (settings as Settings).hooks;
    if (hooks !== undefined && (typeof hooks !== 'object' || hooks === null || !Object.values(hooks).every(Array.isArray))) {
      return undefined;
    }
    return settings as Settings;
  } catch {
    return undefined;
  }
}

export async function writeSettings(file: string, settings: Settings): Promise<void> {
  const text = JSON.stringify(settings, null, 2) + '\n';
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, text);
  try {
    await fsp.rename(temp, file);
  } catch {
    // Windows refuses the rename while another process has the file open
    await fsp.rm(temp, { force: true });
    await fsp.writeFile(file, text);
  }
}

const isOurs = (group: HookGroup) => group.hooks?.some((hook) => hook.command === HOOK_COMMAND) ?? false;

/** Adds the hooks to Claude Code's user settings, keeping everything else. */
export function addHooks(settings: Settings): Settings {
  const hooks = { ...(settings.hooks ?? {}) };
  for (const event of HOOK_EVENTS) {
    const groups = hooks[event] ?? [];
    if (!groups.some(isOurs)) hooks[event] = [...groups, { hooks: [{ type: 'command', command: HOOK_COMMAND, async: true }] }];
  }
  return { ...settings, hooks };
}

export function removeHooks(settings: Settings): Settings {
  if (!settings.hooks) return settings;
  const hooks = { ...settings.hooks };
  for (const event of HOOK_EVENTS) {
    const groups = (hooks[event] ?? []).filter((group) => !isOurs(group));
    if (groups.length > 0) hooks[event] = groups;
    else delete hooks[event];
  }
  const rest: Settings = { ...settings, hooks };
  if (Object.keys(hooks).length === 0) delete rest.hooks;
  return rest;
}
