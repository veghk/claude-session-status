// Versions before 0.2.0 fed the list from hooks; this removes what they installed.

import { promises as fs } from 'fs';
import * as path from 'path';

interface HookCommand {
  command?: string;
  [key: string]: unknown;
}

interface MatcherGroup {
  hooks?: HookCommand[];
  [key: string]: unknown;
}

export interface Settings {
  hooks?: Record<string, MatcherGroup[]>;
  [key: string]: unknown;
}

const SCRIPT_MARKER = 'session-status/hook.sh';

function isLegacy(hook: HookCommand): boolean {
  return typeof hook.command === 'string' && hook.command.includes(SCRIPT_MARKER);
}

export function hasLegacyHooks(settings: Settings): boolean {
  return Object.values(settings.hooks ?? {}).some((groups) => groups.some((g) => g.hooks?.some(isLegacy)));
}

export function withoutLegacyHooks(settings: Settings): Settings {
  if (!settings.hooks) return settings;
  const hooks: Record<string, MatcherGroup[]> = {};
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

/** Undefined when the file can't be changed safely. */
export function parseSettings(text: string): Settings | undefined {
  try {
    const settings: unknown = JSON.parse(text.replace(/^﻿/, ''));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return undefined;
    const hooks = (settings as Settings).hooks;
    if (hooks !== undefined && (typeof hooks !== 'object' || hooks === null || !Object.values(hooks).every(Array.isArray))) {
      return undefined;
    }
    return settings as Settings;
  } catch {
    return undefined;
  }
}

/** Returns true when it removed something. */
export async function removeLegacyHooks(claudeDir: string): Promise<boolean> {
  const file = path.join(claudeDir, 'settings.json');
  const settings = parseSettings(await fs.readFile(file, 'utf8').catch(() => ''));
  const found = settings !== undefined && hasLegacyHooks(settings);
  if (found) {
    const text = JSON.stringify(withoutLegacyHooks(settings), null, 2) + '\n';
    const temp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temp, text);
    try {
      await fs.rename(temp, file);
    } catch {
      // Windows refuses the rename while another process has the file open
      await fs.rm(temp, { force: true });
      await fs.writeFile(file, text);
    }
  }
  await fs.rm(path.join(claudeDir, 'session-status'), { recursive: true, force: true });
  return found;
}
