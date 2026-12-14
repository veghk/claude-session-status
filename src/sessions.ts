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
      const tasks = reported?.tasks ?? backgroundTasks(shells, agent.pid, state, since, seenStart);
      const subagents = reported?.agents ?? 0;
      return {
        id: agent.sessionId,
        state,
        since,
        title: agent.name?.trim() || folderName(agent.cwd) || agent.sessionId.slice(0, 8),
        cwd: agent.cwd ?? '',
        ...(tasks > 0 ? { tasks } : {}),
        ...(subagents > 0 ? { agents: subagents } : {}),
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
function backgroundTasks(shells: Shell[], pid: number | undefined, state: SessionState, since: number, seenStart: boolean): number {
  if (pid === undefined) return 0;
  const own = shells.filter((shell) => shell.parent === pid);
  if (state === 'idle') return own.length;
  return seenStart ? own.filter((shell) => shell.started < since).length : 0;
}

function folderName(cwd: string | undefined): string | undefined {
  return cwd?.split(/[\\/]+/).filter(Boolean).pop();
}
