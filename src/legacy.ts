// Versions before 0.2.0 fed the list from hooks; this removes what they installed.

import { promises as fs } from 'fs';
import * as path from 'path';
import { HookGroup, Settings, parseSettings, writeSettings } from './hooks';

const SCRIPT_MARKER = 'session-status/hook.sh';

function isLegacy(hook: { command?: string }): boolean {
  return typeof hook.command === 'string' && hook.command.includes(SCRIPT_MARKER);
}

export function hasLegacyHooks(settings: Settings): boolean {
  return Object.values(settings.hooks ?? {}).some((groups) => groups.some((g) => g.hooks?.some(isLegacy)));
}

export function withoutLegacyHooks(settings: Settings): Settings {
  if (!settings.hooks) return settings;
  const hooks: Record<string, HookGroup[]> = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    const kept = groups.flatMap((group) => {
      if (!group.hooks?.some(isLegacy)) return [group];
      const others = group.hooks.filter((h) => !isLegacy(h));
      return others.length > 0 ? [{ ...group, hooks: others }] : [];
    });
    if (kept.length > 0) hooks[event] = kept;
  }
  const rest = { ...settings };
  delete rest.hooks;
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}

/** Returns true when it removed something. */
export async function removeLegacyHooks(claudeDir: string): Promise<boolean> {
  const file = path.join(claudeDir, 'settings.json');
  const settings = parseSettings(await fs.readFile(file, 'utf8').catch(() => ''));
  const found = settings !== undefined && hasLegacyHooks(settings);
  if (found) await writeSettings(file, withoutLegacyHooks(settings));
  await fs.rm(path.join(claudeDir, 'session-status'), { recursive: true, force: true });
  return found;
}
