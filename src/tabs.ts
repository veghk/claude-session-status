import { Session } from './sessions';

/** The label of a tab without a title yet: a new session, which is always running. */
const UNTITLED_LABEL = 'Claude Code';

/**
 * Whether a Claude Code tab label belongs to a session title. Mirrors how Claude Code
 * labels its tabs: long titles are cut and end in an ellipsis, duplicates get trailing spaces.
 */
export function tabLabelMatches(label: string, title: string): boolean {
  const tab = collapse(label);
  const session = collapse(title);
  if (tab === '' || session === '') return false;
  if (tab.endsWith('…')) {
    const prefix = tab.slice(0, -1);
    return prefix !== '' && session.startsWith(prefix);
  }
  return tab === session;
}

/**
 * Adds the Claude Code tabs that no session reports for. After a window reload Claude Code
 * starts a tab's session only once the tab is shown, so until then it sends no hook events.
 */
export function withOpenTabs(sessions: Session[], tabLabels: string[]): Session[] {
  const silent = tabLabels.filter(
    (label) => collapse(label) !== UNTITLED_LABEL && !sessions.some((s) => tabLabelMatches(label, s.title)),
  );
  return [
    ...sessions,
    ...silent.map((label) => ({ id: `tab:${label}`, state: 'inactive' as const, since: 0, title: collapse(label), cwd: '', tabOnly: true })),
  ];
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
