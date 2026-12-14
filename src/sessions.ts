import { Agent, SessionState, needsAttention, stateOf, stateRank } from './state';
import { Background } from './hooks';
import { Shell } from './tasks';

export interface Session {
  id: string;
  state: SessionState;
  /** When this extension first saw the session in its current state, in ms since epoch. */
  since: number;
  title: string;
  cwd: string;
  /** A Claude Code tab of this window whose session is not running. */
  tabOnly?: boolean;
  /** Background commands and other tasks, apart from the session's own state. */
  tasks?: number;
  /** Subagents, known only with the optional hooks on. */
  agents?: number;
  /** What runs in the background, one line each. */
  background?: string[];
}

export function parseAgents(json: string): Agent[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('claude agents --json did not print a list');
  return parsed.filter((a): a is Agent => typeof a === 'object' && a !== null && typeof a.sessionId === 'string');
}

/** Turns agent lists into sessions, remembering when each one changed state. */
export class SessionTracker {
  private readonly known = new Map<string, { state: SessionState; since: number; seenStart: boolean }>();

  /** @param hooked what the optional hooks last reported, by session id */
  update(agents: Agent[], now = Date.now(), shells: Shell[] = [], hooked = new Map<string, Background>()): Session[] {
    const seen = new Set<string>();
    const sessions = agents.map((agent) => {
      seen.add(agent.sessionId);
      const state = stateOf(agent);
      const known = this.known.get(agent.sessionId);
      const same = known?.state === state;
      const since = same ? known.since : now;
      const seenStart = same ? known.seenStart : known !== undefined;
      this.known.set(agent.sessionId, { state, since, seenStart });
      const reported = hooked.get(agent.sessionId);
      const own = reported ? [] : backgroundShells(shells, agent.pid, state, since, seenStart);
      const tasks = reported?.tasks ?? own.length;
      const subagents = reported?.agents ?? 0;
      const background = reported?.labels ?? own.flatMap((shell) => (shell.command ? [shell.command] : []));
      return {
        id: agent.sessionId,
        state,
        since,
        title: agent.name?.trim() || folderName(agent.cwd) || agent.sessionId.slice(0, 8),
        cwd: agent.cwd ?? '',
        ...(tasks > 0 ? { tasks } : {}),
        ...(subagents > 0 ? { agents: subagents } : {}),
        ...(background.length > 0 ? { background } : {}),
      };
    });
    for (const id of this.known.keys()) {
      if (!seen.has(id)) this.known.delete(id);
    }
    return sortSessions(sessions);
  }
}

/** Waiting sessions first, longest wait on top; then the rest, newest change first. */
export function sortSessions(sessions: Session[]): Session[] {
  return [...sessions].sort((a, b) => {
    const byState = stateRank(a.state) - stateRank(b.state);
    if (byState !== 0) return byState;
    return needsAttention(a.state) ? a.since - b.since : b.since - a.since;
  });
}

/**
 * An idle session runs only background commands. A busy one may run its own too, so only the commands
 * started before its current state count, and none when that start was not seen.
 */
function backgroundShells(shells: Shell[], pid: number | undefined, state: SessionState, since: number, seenStart: boolean): Shell[] {
  if (pid === undefined) return [];
  const own = shells.filter((shell) => shell.parent === pid);
  if (state === 'idle') return own;
  return seenStart ? own.filter((shell) => shell.started < since) : [];
}

/** Whether a session runs in one of the folders or below it. Case is ignored, as on Windows and macOS. */
export function inFolders(cwd: string, folders: string[]): boolean {
  const normal = (dir: string) => dir.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  const dir = normal(cwd);
  return folders.some((folder) => {
    const root = normal(folder);
    return dir === root || dir.startsWith(root + '/');
  });
}

function folderName(cwd: string | undefined): string | undefined {
  return cwd?.split(/[\\/]+/).filter(Boolean).pop();
}
