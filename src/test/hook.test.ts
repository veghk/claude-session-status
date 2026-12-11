import { execFileSync } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { hookCommand } from '../hooks';

const SCRIPT = path.join(__dirname, '..', '..', 'hook', 'hook.sh');
const BASH = process.env.HOOK_TEST_BASH ?? 'bash';
const SESSION = '0b6c2a52-3f1e-4c3a-9d55-3a1f0e2b7c11';

describe('hook.sh', () => {
  let dir: string;
  let sessions: string;

  // runs the script the way Claude Code does: the configured command in a bash shell
  const run = (payload: object | string) =>
    execFileSync(BASH, ['-c', hookCommand(dir)], {
      input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  const read = (name = `${SESSION}.json`) => JSON.parse(readFileSync(path.join(sessions, name), 'utf8'));

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'hook-'));
    sessions = path.join(dir, 'session-status', 'sessions');
    mkdirSync(path.join(dir, 'session-status'));
    copyFileSync(SCRIPT, path.join(dir, 'session-status', 'hook.sh'));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('records the event and the fields the extension needs', () => {
    run({
      session_id: SESSION,
      transcript_path: 'C:\\Users\\me\\.claude\\projects\\x\\s.jsonl',
      cwd: 'C:\\work\\repo',
      hook_event_name: 'PreToolUse',
      tool_name: 'AskUserQuestion',
      tool_input: { questions: [{ question: 'Which "cwd" do you mean?' }] },
    });
    assert.deepEqual(read(), {
      event: 'PreToolUse',
      notification_type: '',
      tool_name: 'AskUserQuestion',
      transcript_path: 'C:\\Users\\me\\.claude\\projects\\x\\s.jsonl',
      cwd: 'C:\\work\\repo',
    });
  });

  it('reads pretty printed payloads', () => {
    run(JSON.stringify({ session_id: SESSION, hook_event_name: 'Stop', cwd: '/home/me/repo' }, null, 2));
    assert.equal(read().event, 'Stop');
    assert.equal(read().cwd, '/home/me/repo');
  });

  it('ignores keys inside tool_input', () => {
    run({
      session_id: SESSION,
      cwd: '/repo',
      hook_event_name: 'PostToolUse',
      tool_name: 'Write',
      tool_input: { agent_id: 'worker-1', cwd: '/elsewhere', content: '{"tool_name": "Bash"}' },
    });
    assert.deepEqual(readdirSync(sessions), [`${SESSION}.json`]);
    assert.equal(read().cwd, '/repo');
    assert.equal(read().tool_name, 'Write');
  });

  it('handles a payload of several megabytes quickly', () => {
    const started = Date.now();
    run({
      session_id: SESSION,
      cwd: '/repo',
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: { content: 'x'.repeat(3_000_000) },
    });
    assert.equal(read().tool_name, 'Edit');
    assert.ok(Date.now() - started < 3000, 'took longer than 3 s');
  });

  it('writes subagent events to their own file and removes it when the subagent stops', () => {
    run({ session_id: SESSION, agent_id: 'a1b2c3', hook_event_name: 'PermissionRequest' });
    assert.equal(read(`${SESSION}.a1b2c3.json`).event, 'PermissionRequest');
    assert.equal(existsSync(path.join(sessions, `${SESSION}.json`)), false);

    run({ session_id: SESSION, agent_id: 'a1b2c3', hook_event_name: 'SubagentStop' });
    assert.equal(existsSync(path.join(sessions, `${SESSION}.a1b2c3.json`)), false);
  });

  it('never removes the main file on a SubagentStop without an agent id', () => {
    run({ session_id: SESSION, hook_event_name: 'Stop' });
    run({ session_id: SESSION, hook_event_name: 'SubagentStop' });
    assert.equal(read().event, 'Stop');
  });

  it('removes every file of a session when it ends', () => {
    run({ session_id: SESSION, hook_event_name: 'Stop' });
    run({ session_id: SESSION, agent_id: 'a1', hook_event_name: 'PostToolUse' });
    run({ session_id: 'other', hook_event_name: 'Stop' });
    run({ session_id: SESSION, hook_event_name: 'SessionEnd' });
    assert.deepEqual(readdirSync(sessions), ['other.json']);
  });

  it('skips notifications that do not need the user', () => {
    run({ session_id: SESSION, hook_event_name: 'Stop' });
    run({ session_id: SESSION, hook_event_name: 'Notification', notification_type: 'idle_prompt' });
    assert.equal(read().event, 'Stop');
    run({ session_id: SESSION, hook_event_name: 'Notification', notification_type: 'permission_prompt' });
    assert.equal(read().notification_type, 'permission_prompt');
  });

  it('ignores payloads with an unsafe session id', () => {
    run({ session_id: '../../evil', hook_event_name: 'Stop' });
    run('not json');
    assert.equal(existsSync(sessions), false);
  });

  it('exits cleanly when it cannot write', () => {
    writeFileSync(sessions, 'a file where the folder should be');
    assert.doesNotThrow(() => run({ session_id: SESSION, hook_event_name: 'Stop' }));
  });
});
