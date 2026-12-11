import { Session } from './sessions';

/** The label of a tab without a name yet: a new session, which is always running. */
const UNTITLED_LABEL = 'Claude Code';

/**
 * Whether a Claude Code tab label shows a session name. Claude Code cuts long labels
 * and ends them in an ellipsis, and pads duplicate labels with spaces.
 */
export function tabLabelMatches(label: string, name: string): boolean {
  const tab = collapse(label);
  const session = collapse(name);
  if (tab === '' || session === '') return false;
  if (tab.endsWith('…')) {
    const prefix = tab.slice(0, -1);
    return prefix !== '' && session.startsWith(prefix);
  }
  return tab === session;
}

/**
 * Adds the Claude Code tabs that no running session belongs to. After a window reload,
 * VS Code starts a tab's session only when the tab is shown.
 */
export function withSilentTabs(sessions: Session[], tabLabels: string[]): Session[] {
  const silent = tabLabels.filter(
    (label) => collapse(label) !== UNTITLED_LABEL && !sessions.some((s) => tabLabelMatches(label, s.title)),
  );
  const tabs = silent.map((label) => ({ id: `tab:${label}`, state: 'inactive' as const, since: 0, title: collapse(label), cwd: '', tabOnly: true }));
  return [...sessions, ...tabs];
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
