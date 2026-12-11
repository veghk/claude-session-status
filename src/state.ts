export type SessionState =
  | 'permission'
  | 'question'
  | 'working'
  | 'error'
  | 'interrupted'
  | 'done'
  | 'idle'
  | 'inactive';

/** What hook.sh writes for each session. */
export interface HookRecord {
  event: string;
  notification_type?: string;
  tool_name?: string;
  transcript_path?: string;
  cwd?: string;
}

export function stateOf(record: HookRecord): SessionState | undefined {
  switch (record.event) {
    case 'SessionStart':
      return 'idle';
    case 'UserPromptSubmit':
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return 'working';
    case 'PreToolUse':
      return record.tool_name === 'AskUserQuestion' ? 'question' : 'working';
    case 'PermissionRequest':
      return 'permission';
    case 'Notification':
      if (record.notification_type === 'permission_prompt') return 'permission';
      if (record.notification_type === 'elicitation_dialog') return 'question';
      return undefined;
    case 'Stop':
      return 'done';
    case 'StopFailure':
      return 'error';
    case 'Interrupt':
      return 'interrupted';
    default:
      return undefined;
  }
}

export function needsAttention(state: SessionState): boolean {
  return state === 'permission' || state === 'question';
}

const ORDER: SessionState[] = ['permission', 'question', 'working', 'error', 'interrupted', 'done', 'idle', 'inactive'];

export function stateRank(state: SessionState): number {
  return ORDER.indexOf(state);
}
