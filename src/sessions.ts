import { Agent, SessionState, needsAttention, stateOf, stateRank } from './state';

export interface Session {
  id: string;
  state: SessionState;
  /** When this extension first saw the session in its current state, in ms since epoch. */
  since: number;
  title: string;
  cwd: string;
  /** A Claude Code tab of this window whose session is not running. */
  tabOnly?: boolean;
}

export function parseAgents(json: string): Agent[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('claude agents --json did not print a list');
  return parsed.filter((a): a is Agent => typeof a === 'object' && a !== null && typeof a.sessionId === 'string');
}

/** Turns agent lists into sessions, remembering when each one changed state. */
export class SessionTracker {
  private readonly known = new Map<string, { state: SessionState; since: number }>();

  update(agents: Agent[], now = Date.now()): Session[] {
    const seen = new Set<string>();
    const sessions = agents.map((agent) => {
      seen.add(agent.sessionId);
      const state = stateOf(agent);
      const known = this.known.get(agent.sessionId);
      const since = known?.state === state ? known.since : now;
      this.known.set(agent.sessionId, { state, since });
      return {
        id: agent.sessionId,
        state,
        since,
        title: agent.name?.trim() || folderName(agent.cwd) || agent.sessionId.slice(0, 8),
        cwd: agent.cwd ?? '',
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

function folderName(cwd: string | undefined): string | undefined {
  return cwd?.split(/[\\/]+/).filter(Boolean).pop();
}
