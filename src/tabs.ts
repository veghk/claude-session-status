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

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
