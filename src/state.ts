export type SessionState = 'permission' | 'input' | 'working' | 'failed' | 'idle' | 'done' | 'stopped' | 'inactive';

/** One entry of `claude agents --json`, the documented way to read session state. */
export interface Agent {
  sessionId: string;
  pid?: number;
  name?: string;
  cwd?: string;
  kind?: string;
  /** Set while the session's process runs. */
  status?: 'busy' | 'waiting' | 'idle';
  waitingFor?: string;
  /** Set for background sessions. */
  state?: 'working' | 'blocked' | 'done' | 'failed' | 'stopped';
}

const PERMISSION_WAITS = ['permission prompt', 'sandbox request'];

export function stateOf(agent: Agent): SessionState {
  switch (agent.status) {
    case 'waiting':
      return PERMISSION_WAITS.includes(agent.waitingFor ?? '') ? 'permission' : 'input';
    case 'busy':
      return 'working';
    default:
      return fromBackground(agent.state);
  }
}

/** An idle process, or a background session's own state. */
function fromBackground(state: Agent['state']): SessionState {
  switch (state) {
    case 'working':
      return 'working';
    case 'blocked':
      return 'input';
    case 'failed':
      return 'failed';
    case 'stopped':
      return 'stopped';
    case 'done':
      return 'done';
    default:
      return 'idle';
  }
}

export function needsAttention(state: SessionState): boolean {
  return state === 'permission' || state === 'input';
}

const ORDER: SessionState[] = ['permission', 'input', 'working', 'failed', 'idle', 'done', 'stopped', 'inactive'];

export function stateRank(state: SessionState): number {
  return ORDER.indexOf(state);
}
