import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Session, SessionTracker, parseAgents, sortSessions } from '../sessions';
import { Agent, stateOf } from '../state';

const agent = (fields: Partial<Agent> = {}): Agent => ({ sessionId: 's1', ...fields });

describe('stateOf', () => {
  const cases: Array<[Partial<Agent>, string]> = [
    [{ status: 'busy' }, 'working'],
    [{ status: 'idle' }, 'idle'],
    [{ status: 'waiting', waitingFor: 'permission prompt' }, 'permission'],
    [{ status: 'waiting', waitingFor: 'sandbox request' }, 'permission'],
    [{ status: 'waiting', waitingFor: 'input needed' }, 'input'],
    [{ status: 'waiting', waitingFor: 'dialog open' }, 'input'],
    [{ status: 'waiting' }, 'input'],
    [{ kind: 'background', state: 'working' }, 'working'],
    [{ kind: 'background', state: 'blocked' }, 'input'],
    [{ kind: 'background', state: 'done' }, 'done'],
    [{ kind: 'background', state: 'failed' }, 'failed'],
    [{ kind: 'background', state: 'stopped' }, 'stopped'],
    [{ kind: 'background', status: 'idle', state: 'done' }, 'done'],
    [{}, 'idle'],
  ];
  for (const [fields, expected] of cases) {
    it(`${JSON.stringify(fields)} is ${expected}`, () => {
      assert.equal(stateOf(agent(fields)), expected);
    });
  }
});

describe('parseAgents', () => {
  it('keeps entries with a session id', () => {
    const agents = parseAgents(JSON.stringify([{ sessionId: 'a', status: 'busy' }, { pid: 1 }, null, 'x']));
    assert.deepEqual(agents, [{ sessionId: 'a', status: 'busy' }]);
  });

  it('rejects output that is not a list', () => {
    assert.throws(() => parseAgents('{"error":"x"}'), /did not print a list/);
    assert.throws(() => parseAgents('not json'));
  });
});

describe('SessionTracker', () => {
  it('uses the session name, then the folder name, then the id', () => {
    const sessions = new SessionTracker().update([
      agent({ sessionId: 'aaaaaaaa-1', name: 'Fix the parser', cwd: '/w/repo', status: 'busy' }),
      agent({ sessionId: 'bbbbbbbb-2', name: '  ', cwd: 'C:\\work\\shop\\', status: 'busy' }),
      agent({ sessionId: 'cccccccc-3', status: 'busy' }),
    ]);
    assert.deepEqual(
      sessions.map((s) => s.title),
      ['Fix the parser', 'shop', 'cccccccc'],
    );
  });

  it('follows a rename, since the id stays the same', () => {
    const tracker = new SessionTracker();
    tracker.update([agent({ name: 'Old name', status: 'idle' })], 1000);
    const [session] = tracker.update([agent({ name: 'New name', status: 'idle' })], 2000);
    assert.equal(session.title, 'New name');
    assert.equal(session.since, 1000);
  });

  it('keeps the time a state started, and resets it on a change', () => {
    const tracker = new SessionTracker();
    tracker.update([agent({ status: 'busy' })], 1000);
    assert.equal(tracker.update([agent({ status: 'busy' })], 2000)[0].since, 1000);
    assert.equal(tracker.update([agent({ status: 'waiting', waitingFor: 'permission prompt' })], 3000)[0].since, 3000);
  });

  it('forgets sessions that are gone', () => {
    const tracker = new SessionTracker();
    tracker.update([agent({ status: 'busy' })], 1000);
    tracker.update([], 2000);
    assert.equal(tracker.update([agent({ status: 'busy' })], 3000)[0].since, 3000);
  });
});

describe('sortSessions', () => {
  const session = (id: string, state: Session['state'], since: number): Session => ({ id, state, since, title: id, cwd: '' });

  it('puts the longest wait first, then the rest newest first', () => {
    const sorted = sortSessions([
      session('done-old', 'done', 1),
      session('input-new', 'input', 50),
      session('working', 'working', 10),
      session('permission-old', 'permission', 5),
      session('idle-new', 'idle', 30),
      session('permission-new', 'permission', 40),
    ]);
    assert.deepEqual(
      sorted.map((s) => s.id),
      ['permission-old', 'permission-new', 'input-new', 'working', 'idle-new', 'done-old'],
    );
  });
});
