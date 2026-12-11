import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { HOOK_EVENTS, HookInstaller, Settings, hookCommand, hookStatus, parseSettings, withHooks, withoutHooks } from '../hooks';

const COMMAND = `source '/home/me/.claude/session-status/hook.sh'`;

describe('settings merge', () => {
  const foreign = { type: 'command', command: 'notify-send done' };
  const settings: Settings = {
    model: 'opus',
    hooks: { Stop: [{ hooks: [foreign] }] },
  };

  it('adds one group per event and keeps existing hooks', () => {
    const result = withHooks(settings, COMMAND);
    assert.equal(result.model, 'opus');
    assert.deepEqual(Object.keys(result.hooks!).sort(), HOOK_EVENTS.map((e) => e.event).sort());
    assert.deepEqual(result.hooks!.Stop[0], { hooks: [foreign] });
    assert.deepEqual(result.hooks!.PreToolUse, [
      { matcher: 'AskUserQuestion', hooks: [{ type: 'command', command: COMMAND, shell: 'bash', timeout: 5 }] },
    ]);
  });

  it('does not duplicate on a second install', () => {
    assert.deepEqual(withHooks(withHooks(settings, COMMAND), COMMAND), withHooks(settings, COMMAND));
  });

  it('removes only its own hooks', () => {
    assert.deepEqual(withoutHooks(withHooks(settings, COMMAND)), settings);
    assert.deepEqual(withoutHooks(withHooks({}, COMMAND)), {});
  });

  it('keeps foreign hooks that share a group with its own', () => {
    const shared: Settings = { hooks: { Stop: [{ hooks: [foreign, { type: 'command', command: COMMAND }] }, { matcher: 'x' }] } };
    assert.deepEqual(withoutHooks(shared), { hooks: { Stop: [{ hooks: [foreign] }, { matcher: 'x' }] } });
  });
});

describe('hookStatus', () => {
  it('is installed after an install, whatever else is configured', () => {
    const installed = withHooks({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } }, COMMAND);
    assert.equal(hookStatus(installed, COMMAND), 'installed');
  });

  it('is missing without any of its hooks', () => {
    assert.equal(hookStatus({}, COMMAND), 'missing');
    assert.equal(hookStatus({ hooks: { Stop: [{ hooks: [{ command: 'say done' }] }] } }, COMMAND), 'missing');
  });

  it('is outdated after a change of path, matcher, option or event list', () => {
    assert.equal(hookStatus(withHooks({}, `source '/old/session-status/hook.sh'`), COMMAND), 'outdated');

    const matcher = withHooks({}, COMMAND);
    matcher.hooks!.PreToolUse[0].matcher = 'Other';
    assert.equal(hookStatus(matcher, COMMAND), 'outdated');

    const timeout = withHooks({}, COMMAND);
    timeout.hooks!.Stop[0].hooks![0].timeout = 30;
    assert.equal(hookStatus(timeout, COMMAND), 'outdated');

    const missingEvent = withHooks({}, COMMAND);
    delete missingEvent.hooks!.Interrupt;
    assert.equal(hookStatus(missingEvent, COMMAND), 'outdated');
  });
});

describe('hookCommand', () => {
  it('uses forward slashes and single quotes', () => {
    assert.equal(hookCommand('C:\\Users\\me\\.claude'), `source 'C:/Users/me/.claude/session-status/hook.sh'`);
  });

  it('keeps a path with shell characters literal', () => {
    assert.equal(hookCommand(`/home/o'neil/$x`), `source '/home/o'\\''neil/$x/session-status/hook.sh'`);
  });
});

describe('parseSettings', () => {
  it('accepts an empty file and a byte order mark', () => {
    assert.deepEqual(parseSettings('', 'f'), {});
    assert.deepEqual(parseSettings('\uFEFF{"theme":"dark"}', 'f'), { theme: 'dark' });
  });

  it('rejects files it cannot safely change', () => {
    assert.throws(() => parseSettings('{ "theme": "dark", }', 'f'), /not valid JSON/);
    assert.throws(() => parseSettings('null', 'f'), /does not contain a JSON object/);
    assert.throws(() => parseSettings('{"hooks":{"Stop":{}}}', 'f'), /unexpected shape/);
  });
});

describe('HookInstaller', () => {
  let dir: string;
  let installer: HookInstaller;
  const settingsFile = () => path.join(dir, 'settings.json');
  const bundled = path.join(__dirname, '..', '..', 'hook', 'hook.sh');

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'claude-'));
    installer = new HookInstaller(dir, bundled);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('installs the script and the hooks, then removes the hooks', async () => {
    writeFileSync(settingsFile(), JSON.stringify({ theme: 'dark' }));
    assert.equal(await installer.status(), 'missing');

    await installer.install();
    assert.equal(await installer.status(), 'installed');
    assert.equal(readFileSync(path.join(dir, 'session-status', 'hook.sh'), 'utf8'), readFileSync(bundled, 'utf8'));
    assert.deepEqual(readdirSync(dir).sort(), ['session-status', 'settings.json']);

    await installer.uninstall();
    assert.deepEqual(JSON.parse(readFileSync(settingsFile(), 'utf8')), { theme: 'dark' });
  });

  it('creates the settings file when there is none', async () => {
    await installer.install();
    assert.equal(await installer.status(), 'installed');
  });

  it('leaves invalid settings untouched', async () => {
    writeFileSync(settingsFile(), '{ "theme": "dark", }');
    await assert.rejects(installer.install(), /not valid JSON/);
    assert.equal(readFileSync(settingsFile(), 'utf8'), '{ "theme": "dark", }');
  });
});
