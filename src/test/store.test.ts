import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { SessionStore } from '../store';

const AGENT = JSON.stringify([{ sessionId: 'a1', name: 'Add CSV export', status: 'busy' }]);

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SessionStore', () => {
  let store: SessionStore | undefined;
  let dir = '';

  afterEach(() => {
    store?.dispose();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  function sessionDir(): string {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-status-'));
    return dir;
  }

  it('reads the sessions once at start and again when a session file changes', async () => {
    const watched = sessionDir();
    let runs = 0;
    store = new SessionStore(() => ['claude'], watched, async () => {
      runs++;
      return AGENT;
    });

    await until(() => runs === 1);
    assert.equal(store.sessions[0].state, 'working');
    await pause(500);
    assert.equal(runs, 1);

    fs.writeFileSync(path.join(watched, '1234.json'), '{}');
    await until(() => runs === 2);
  });

  it('reads again after a check that a file change interrupted', async () => {
    const watched = sessionDir();
    const pending: Array<(output: string) => void> = [];
    store = new SessionStore(() => ['claude'], watched, () => new Promise((resolve) => pending.push(resolve)));

    await until(() => pending.length === 1);
    fs.writeFileSync(path.join(watched, '1234.json'), '{}');
    await pause(500);
    assert.equal(pending.length, 1);

    pending[0]('[]');
    await until(() => pending.length === 2);
  });

  it('tells listeners only when the list changes', async () => {
    const watched = sessionDir();
    let changes = 0;
    store = new SessionStore(() => ['claude'], watched, async () => AGENT);
    store.onDidChange(() => changes++);

    await until(() => changes === 1);
    fs.writeFileSync(path.join(watched, '1234.json'), '{}');
    await pause(500);
    assert.equal(changes, 1);
  });

  it('still reads the sessions without a session folder', async () => {
    let runs = 0;
    store = new SessionStore(() => ['claude'], path.join(os.tmpdir(), 'session-status-missing'), async () => {
      runs++;
      return AGENT;
    });

    await until(() => runs === 1);
    assert.equal(store.error, undefined);
    assert.equal(store.sessions.length, 1);
  });
});
