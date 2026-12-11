import { promises as fs } from 'fs';
import * as path from 'path';

/** The events hook.sh listens to, with the matchers that keep it quiet otherwise. */
export const HOOK_EVENTS: ReadonlyArray<{ event: string; matcher?: string }> = [
  { event: 'SessionStart', matcher: 'startup|resume|clear' },
  { event: 'UserPromptSubmit' },
  { event: 'PreToolUse', matcher: 'AskUserQuestion' },
  { event: 'PermissionRequest' },
  { event: 'PostToolUse' },
  { event: 'PostToolUseFailure' },
  { event: 'Notification', matcher: 'permission_prompt|elicitation_dialog' },
  { event: 'Stop' },
  { event: 'StopFailure' },
  { event: 'Interrupt' },
  { event: 'SubagentStop' },
  { event: 'SessionEnd' },
];

interface HookCommand {
  type?: string;
  command?: string;
  [key: string]: unknown;
}

interface MatcherGroup {
  matcher?: string;
  hooks?: HookCommand[];
  [key: string]: unknown;
}

export interface Settings {
  hooks?: Record<string, MatcherGroup[]>;
  [key: string]: unknown;
}

/** installed: up to date. outdated: ours, from an older version. missing: none of ours. */
export type HookStatus = 'installed' | 'outdated' | 'missing';

const SCRIPT_MARKER = 'session-status/hook.sh';

export function scriptPath(claudeDir: string): string {
  return path.join(claudeDir, 'session-status', 'hook.sh');
}

export function hookCommand(claudeDir: string): string {
  const file = scriptPath(claudeDir).replace(/\\/g, '/');
  return `source '${file.replace(/'/g, `'\\''`)}'`;
}

function isOurs(hook: HookCommand): boolean {
  return typeof hook.command === 'string' && hook.command.includes(SCRIPT_MARKER);
}

export function withoutHooks(settings: Settings): Settings {
  if (!settings.hooks) return settings;
  const hooks: Record<string, MatcherGroup[]> = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    const kept = groups.flatMap((group) => {
      if (!group.hooks?.some(isOurs)) return [group];
      const others = group.hooks.filter((h) => !isOurs(h));
      return others.length > 0 ? [{ ...group, hooks: others }] : [];
    });
    if (kept.length > 0) hooks[event] = kept;
  }
  const rest = { ...settings };
  delete rest.hooks;
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}

export function withHooks(settings: Settings, command: string): Settings {
  const clean = withoutHooks(settings);
  const hooks = { ...(clean.hooks ?? {}) };
  for (const { event, matcher } of HOOK_EVENTS) {
    const group: MatcherGroup = {
      ...(matcher ? { matcher } : {}),
      hooks: [{ type: 'command', command, shell: 'bash', timeout: 5 }],
    };
    hooks[event] = [...(hooks[event] ?? []), group];
  }
  return { ...clean, hooks };
}

export function hookStatus(settings: Settings, command: string): HookStatus {
  const ours = ownGroups(settings);
  if (Object.keys(ours).length === 0) return 'missing';
  return canonical(ours) === canonical(ownGroups(withHooks({}, command))) ? 'installed' : 'outdated';
}

function ownGroups(settings: Settings): Record<string, MatcherGroup[]> {
  const result: Record<string, MatcherGroup[]> = {};
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    const own = groups
      .filter((group) => group.hooks?.some(isOurs))
      .map((group) => ({ ...group, hooks: group.hooks?.filter(isOurs) }));
    if (own.length > 0) result[event] = own;
  }
  return result;
}

function canonical(groups: Record<string, MatcherGroup[]>): string {
  return JSON.stringify(Object.keys(groups).sort().map((event) => [event, groups[event]]));
}

export function parseSettings(text: string, file: string): Settings {
  const body = text.replace(/^﻿/, '');
  if (body.trim() === '') return {};
  let settings: unknown;
  try {
    settings = JSON.parse(body);
  } catch {
    throw new Error(`${file} is not valid JSON, so it was left unchanged.`);
  }
  if (!isObject(settings)) throw new Error(`${file} does not contain a JSON object, so it was left unchanged.`);
  const hooks = settings.hooks;
  if (hooks !== undefined && (!isObject(hooks) || !Object.values(hooks).every(Array.isArray))) {
    throw new Error(`The "hooks" entry in ${file} has an unexpected shape, so it was left unchanged.`);
  }
  return settings as Settings;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class HookInstaller {
  private readonly settingsFile: string;

  constructor(
    private readonly claudeDir: string,
    private readonly bundledScript: string,
  ) {
    this.settingsFile = path.join(claudeDir, 'settings.json');
  }

  async status(): Promise<HookStatus> {
    try {
      return hookStatus(await this.readSettings(), hookCommand(this.claudeDir));
    } catch {
      return 'missing';
    }
  }

  async install(): Promise<void> {
    const settings = await this.readSettings();
    await this.syncScript();
    await this.writeSettings(withHooks(settings, hookCommand(this.claudeDir)));
  }

  async uninstall(): Promise<void> {
    await this.writeSettings(withoutHooks(await this.readSettings()));
  }

  /** Copies the bundled hook.sh over the installed one when they differ. */
  async syncScript(): Promise<void> {
    const target = scriptPath(this.claudeDir);
    const bundled = await fs.readFile(this.bundledScript, 'utf8');
    const current = await fs.readFile(target, 'utf8').catch(() => undefined);
    if (current === bundled) return;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bundled, { mode: 0o755 });
  }

  private async readSettings(): Promise<Settings> {
    const text = await fs.readFile(this.settingsFile, 'utf8').catch(() => '');
    return parseSettings(text, this.settingsFile);
  }

  /** Writes next to the file and renames, so readers never see half a file. */
  private async writeSettings(settings: Settings): Promise<void> {
    const text = JSON.stringify(settings, null, 2) + '\n';
    const temp = `${this.settingsFile}.${process.pid}.tmp`;
    await fs.mkdir(this.claudeDir, { recursive: true });
    await fs.writeFile(temp, text);
    try {
      await fs.rename(temp, this.settingsFile);
    } catch {
      // Windows refuses the rename while another process has the file open
      await fs.rm(temp, { force: true });
      await fs.writeFile(this.settingsFile, text);
    }
  }
}
