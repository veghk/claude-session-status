import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Entry, Session, SessionReader, combine, scanTitles, sortSessions, titleOf } from '../sessions';
import { HookRecord, stateOf } from '../state';

const HOUR = 3_600_000;
const line = (entry: object) => JSON.stringify(entry) + '\n';

describe('stateOf', () => {
  const cases: Array<[HookRecord, string | undefined]> = [
    [{ event: 'SessionStart' }, 'idle'],
    [{ event: 'UserPromptSubmit' }, 'working'],
    [{ event: 'PreToolUse', tool_name: 'AskUserQuestion' }, 'question'],
    [{ event: 'PermissionRequest', tool_name: 'Bash' }, 'permission'],
    [{ event: 'Notification', notification_type: 'permission_prompt' }, 'permission'],
    [{ event: 'Notification', notification_type: 'elicitation_dialog' }, 'question'],
    [{ event: 'Notification', notification_type: 'idle_prompt' }, undefined],
    [{ event: 'PostToolUse', tool_name: 'Bash' }, 'working'],
    [{ event: 'Stop' }, 'done'],
    [{ event: 'StopFailure' }, 'error'],
    [{ event: 'Interrupt' }, 'interrupted'],
    [{ event: 'Unknown' }, undefined],
  ];
  for (const [record, expected] of cases) {
    it(`${record.event} ${record.tool_name ?? record.notification_type ?? ''}`.trim(), () => {
      assert.equal(stateOf(record), expected);
    });
  }
});

describe('combine', () => {
  const entry = (state: Entry['state'], mtime: number, agent?: string): Entry => ({
    session: 's',
    agent,
    state,
    mtime,
    record: { event: '' },
  });

  it('shows a waiting subagent while the main session works', () => {
    assert.deepEqual(combine(entry('working', 200), [entry('permission', 100, 'a')]), { state: 'permission', since: 100 });
  });

  it('ignores a subagent that asked before the main session finished', () => {
    assert.deepEqual(combine(entry('done', 200), [entry('question', 100, 'a')]), { state: 'done', since: 200 });
  });

  it('shows a background subagent still working after the main turn ended', () => {
    assert.deepEqual(combine(entry('done', 100), [entry('working', 200, 'a')]), { state: 'working', since: 200 });
  });

  it('ignores subagent work from before the main turn ended', () => {
    assert.deepEqual(combine(entry('interrupted', 200), [entry('working', 100, 'a')]), { state: 'interrupted', since: 200 });
  });
});

describe('sortSessions', () => {
  const session = (id: string, state: Session['state'], since: number): Session => ({ id, state, since, title: id, cwd: '' });

  it('puts the longest wait first, then the rest newest first', () => {
    const sorted = sortSessions([
      session('done-old', 'done', 1),
      session('asking-new', 'question', 50),
      session('working', 'working', 10),
      session('permission-old', 'permission', 5),
      session('done-new', 'done', 30),
      session('permission-new', 'permission', 40),
    ]);
    assert.deepEqual(
      sorted.map((s) => s.id),
      ['permission-old', 'permission-new', 'asking-new', 'working', 'done-new', 'done-old'],
    );
  });
});

describe('scanTitles', () => {
  it('prefers the latest rename over generated titles', () => {
    const titles = scanTitles(
      line({ type: 'ai-title', aiTitle: 'First' }) +
        line({ type: 'custom-title', customTitle: 'Renamed' }) +
        line({ type: 'ai-title', aiTitle: 'Second' }),
    );
    assert.equal(titleOf(titles), 'Renamed');
  });

  it('uses the latest generated title', () => {
    const titles = scanTitles(line({ type: 'ai-title', aiTitle: 'First' }) + line({ type: 'ai-title', aiTitle: 'Second' }));
    assert.equal(titleOf(titles), 'Second');
  });

  it('is not fooled by a message that quotes an entry', () => {
    const titles = scanTitles(
      line({ type: 'ai-title', aiTitle: 'Real' }) + line({ type: 'user', message: '{"type":"custom-title","customTitle":"Fake"}' }),
    );
    assert.equal(titleOf(titles), 'Real');
  });

  it('skips a cut off first line', () => {
    assert.equal(titleOf(scanTitles(`itle","aiTitle":"Cut"}\n${line({ type: 'ai-title', aiTitle: 'Whole' })}`)), 'Whole');
  });
});

describe('SessionReader', () => {
  let dir: string;
  const now = Date.now();

  const write = (name: string, content: HookRecord | string, age = 0) => {
    const file = path.join(dir, name);
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content) + '\n');
    const time = (now - age) / 1000;
    utimesSync(file, time, time);
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'sessions-'));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads sessions with their transcript title', async () => {
    const transcript = path.join(dir, 'transcript.jsonl');
    writeFileSync(transcript, line({ type: 'ai-title', aiTitle: 'Fix the parser' }));
    write('s1.json', { event: 'Stop', transcript_path: transcript, cwd: '/work/repo' });

    const [session] = await new SessionReader(dir).read(HOUR, now);
    assert.equal(session.id, 's1');
    assert.equal(session.state, 'done');
    assert.equal(session.title, 'Fix the parser');
    assert.equal(session.cwd, '/work/repo');
  });

  it('falls back to the folder name and skips stale, broken and foreign files', async () => {
    write('fresh.json', { event: 'UserPromptSubmit', cwd: 'C:\\work\\repo\\' });
    write('stale.json', { event: 'Stop' }, 2 * HOUR);
    write('broken.json', '{"event":');
    write('notes.txt', 'x');

    const sessions = await new SessionReader(dir).read(HOUR, now);
    assert.deepEqual(
      sessions.map((s) => [s.id, s.title]),
      [['fresh', 'repo']],
    );
  });

  it('reads a file that a racing write left a tail behind in', async () => {
    write('s1.json', JSON.stringify({ event: 'Stop' }) + '\n","cwd":"leftover"}\n');
    const [session] = await new SessionReader(dir).read(HOUR, now);
    assert.equal(session.state, 'done');
  });

  it('keeps the last good state while a file is being written', async () => {
    const reader = new SessionReader(dir);
    write('s1.json', { event: 'PermissionRequest' }, 10_000);
    await reader.read(HOUR, now);
    write('s1.json', '');
    const [session] = await reader.read(HOUR, now);
    assert.equal(session.state, 'permission');
  });

  it('keeps the time a state started while events repeat it', async () => {
    const reader = new SessionReader(dir);
    write('s1.json', { event: 'UserPromptSubmit' }, 60_000);
    const [first] = await reader.read(HOUR, now);
    write('s1.json', { event: 'PostToolUse' });
    const [second] = await reader.read(HOUR, now);
    assert.equal(second.since, first.since);

    write('s1.json', { event: 'Stop' }, -1000);
    const [third] = await reader.read(HOUR, now);
    assert.ok(third.since > first.since);
  });

  it('follows the title as the transcript grows, without rereading it', async () => {
    const transcript = path.join(dir, 'transcript.jsonl');
    writeFileSync(transcript, line({ type: 'ai-title', aiTitle: 'Old' }) + 'x'.repeat(300 * 1024) + '\n');
    write('s1.json', { event: 'Stop', transcript_path: transcript });
    const reader = new SessionReader(dir);
    assert.equal((await reader.read(HOUR, now))[0].title, 'Old');

    appendFileSync(transcript, line({ type: 'custom-title', customTitle: 'Renamed' }) + '{"type":"ai-title","aiTi');
    write('s1.json', { event: 'Stop', transcript_path: transcript }, -1000);
    assert.equal((await reader.read(HOUR, now))[0].title, 'Renamed');
  });

  it('finds a title that is only at the start of a long transcript', async () => {
    const transcript = path.join(dir, 'transcript.jsonl');
    writeFileSync(transcript, line({ type: 'ai-title', aiTitle: 'Early' }) + line({ type: 'user', text: 'y'.repeat(2_500_000) }));
    write('s1.json', { event: 'Stop', transcript_path: transcript });
    assert.equal((await new SessionReader(dir).read(HOUR, now))[0].title, 'Early');
  });

  it('forgets every file of a session', async () => {
    write('s1.json', { event: 'Stop' });
    write('s1.agent.json', { event: 'PermissionRequest' });
    write('s2.json', { event: 'Stop' });
    const reader = new SessionReader(dir);
    await reader.forget('s1');
    assert.deepEqual(
      (await reader.read(HOUR, now)).map((s) => s.id),
      ['s2'],
    );
  });

  it('returns nothing when the folder does not exist', async () => {
    assert.deepEqual(await new SessionReader(path.join(dir, 'missing')).read(HOUR, now), []);
  });
});
