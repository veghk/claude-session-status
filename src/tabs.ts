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

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
