import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { HOOK_COMMAND, HOOK_EVENTS, addHooks, countBackground, readEvents, readEventsFile, removeHooks } from '../hooks';
import { SessionTracker } from '../sessions';

const counts = (background: { tasks: number; agents: number } | undefined) => background && { tasks: background.tasks, agents: background.agents };
const line = (event: object) => JSON.stringify(event) + '\n';
const stop = (session: string, tasks: Array<[string, string]>) =>
  line({ session_id: session, hook_event_name: 'Stop', background_tasks: tasks.map(([id, type]) => ({ id, type, status: 'running' })) });

describe('readEvents', () => {
  it('takes the last list of each session', () => {
    const text = stop('s1', [['b1', 'shell'], ['a1', 'subagent']]) + stop('s2', [['b2', 'shell']]) + stop('s1', [['b1', 'shell']]);
    const sessions = readEvents(text);
    assert.deepEqual(countBackground(sessions.get('s1')!), { tasks: 1, agents: 0, labels: ['shell'] });
    assert.deepEqual(countBackground(sessions.get('s2')!), { tasks: 1, agents: 0, labels: ['shell'] });
  });

  it('adds a subagent when it starts and drops it when it stops', () => {
    const start = line({ session_id: 's1', hook_event_name: 'SubagentStart', agent_id: 'a2' });
    const sessions = readEvents(stop('s1', [['b1', 'shell']]) + start);
    assert.deepEqual(counts(countBackground(sessions.get('s1')!)), { tasks: 1, agents: 1 });
    const end = line({ session_id: 's1', hook_event_name: 'SubagentStop', agent_id: 'a2', background_tasks: [{ id: 'a2', type: 'subagent' }] });
    assert.deepEqual(counts(countBackground(readEvents(stop('s1', [['b1', 'shell']]) + start + end).get('s1')!)), { tasks: 0, agents: 0 });
  });

  it('labels each task for the tooltip', () => {
    const text = line({
      session_id: 's1',
      hook_event_name: 'Stop',
      background_tasks: [
        { id: 'b1', type: 'shell', description: 'Run tests', command: 'npm test' },
        { id: 'a1', type: 'subagent', description: 'Find callers', agent_type: 'Explore' },
        { id: 'm1', type: 'monitor', description: 'Watch the build' },
      ],
    }) + line({ session_id: 's1', hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'Plan' });
    assert.deepEqual(countBackground(readEvents(text).get('s1')!).labels, ['npm test', 'Explore: Find callers', 'Watch the build', 'Plan']);
  });

  it('skips broken and blank lines', () => {
    const sessions = readEvents('{"session_id":"s1","hook_eve\n\n' + stop('s1', [['a1', 'subagent']]));
    assert.deepEqual(counts(countBackground(sessions.get('s1')!)), { tasks: 0, agents: 1 });
  });
});

describe('readEventsFile', () => {
  it('is undefined without the file, and rewrites a big file to the live sessions only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-status-'));
    try {
      const file = path.join(dir, 'events.jsonl');
      assert.equal(readEventsFile(file, new Set()), undefined);
      fs.writeFileSync(file, stop('old', [['b0', 'shell']]).repeat(20_000) + stop('s1', [['a1', 'subagent']]));
      assert.deepEqual(counts(readEventsFile(file, new Set(['s1']))?.get('s1')), { tasks: 0, agents: 1 });
      assert.ok(fs.statSync(file).size < 1000);
      assert.deepEqual([...(readEventsFile(file, new Set(['s1'])) ?? new Map()).keys()], ['s1']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('hook settings', () => {
  it('adds the hooks once, next to the others, and removes only them', () => {
    const settings = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };
    const added = addHooks(addHooks(settings));
    for (const event of HOOK_EVENTS) assert.equal(added.hooks![event].filter((g) => g.hooks?.[0].command === HOOK_COMMAND).length, 1);
    assert.equal(added.hooks!.Stop[0].hooks![0].command, 'say done');
    assert.deepEqual(removeHooks(added), settings);
    assert.deepEqual(removeHooks(addHooks({ theme: 'dark' })), { theme: 'dark' });
  });
});

describe('SessionTracker with hooks', () => {
  it('prefers what the hooks reported over the process list', () => {
    const [session] = new SessionTracker().update(
      [{ sessionId: 's1', pid: 7, status: 'idle' }],
      1000,
      [{ parent: 7, started: 10 }],
      new Map([['s1', { tasks: 0, agents: 2, labels: ['Explore', 'Plan'] }]]),
    );
    assert.equal(session.tasks, undefined);
    assert.equal(session.agents, 2);
    assert.deepEqual(session.background, ['Explore', 'Plan']);
  });
});
