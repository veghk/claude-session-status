import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Settings, parseSettings } from '../hooks';
import { removeLegacyHooks, withoutLegacyHooks } from '../legacy';

const LEGACY = { type: 'command', command: `source '/home/me/.claude/session-status/hook.sh'`, shell: 'bash', timeout: 5 };
const FOREIGN = { type: 'command', command: 'notify-send done' };

describe('withoutLegacyHooks', () => {
  it('removes only the old hooks and drops what becomes empty', () => {
    const settings: Settings = {
      model: 'opus',
      hooks: {
        Stop: [{ hooks: [FOREIGN] }, { hooks: [LEGACY] }],
        PreToolUse: [{ matcher: 'AskUserQuestion', hooks: [LEGACY] }],
        PostToolUse: [{ hooks: [FOREIGN, LEGACY] }, { matcher: 'x' }],
      },
    };
    assert.deepEqual(withoutLegacyHooks(settings), {
      model: 'opus',
      hooks: { Stop: [{ hooks: [FOREIGN] }], PostToolUse: [{ hooks: [FOREIGN] }, { matcher: 'x' }] },
    });
    assert.deepEqual(withoutLegacyHooks({ hooks: { Stop: [{ hooks: [LEGACY] }] } }), {});
  });
});

describe('parseSettings', () => {
  it('reads a byte order mark and refuses shapes it cannot change safely', () => {
    assert.deepEqual(parseSettings('﻿{"theme":"dark"}'), { theme: 'dark' });
    assert.equal(parseSettings('{ "theme": "dark", }'), undefined);
    assert.equal(parseSettings('null'), undefined);
    assert.equal(parseSettings('{"hooks":{"Stop":{}}}'), undefined);
  });
});

describe('removeLegacyHooks', () => {
  let dir: string;
  const settingsFile = () => path.join(dir, 'settings.json');

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'claude-'));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('cleans the settings and the old status folder', async () => {
    writeFileSync(settingsFile(), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [LEGACY] }] } }));
    mkdirSync(path.join(dir, 'session-status', 'sessions'), { recursive: true });

    assert.equal(await removeLegacyHooks(dir), true);
    assert.deepEqual(JSON.parse(readFileSync(settingsFile(), 'utf8')), { theme: 'dark' });
    assert.equal(existsSync(path.join(dir, 'session-status')), false);
  });

  it('leaves settings without old hooks, and invalid ones, untouched', async () => {
    writeFileSync(settingsFile(), '{"theme":"dark"}');
    assert.equal(await removeLegacyHooks(dir), false);
    assert.equal(readFileSync(settingsFile(), 'utf8'), '{"theme":"dark"}');

    writeFileSync(settingsFile(), '{ "theme": "dark", }');
    assert.equal(await removeLegacyHooks(dir), false);
    assert.equal(readFileSync(settingsFile(), 'utf8'), '{ "theme": "dark", }');
  });

  it('copes with a missing settings file', async () => {
    assert.equal(await removeLegacyHooks(dir), false);
  });
});
