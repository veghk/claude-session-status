import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePs, parseWindows } from '../tasks';

describe('parsePs', () => {
  it('keeps the Claude Code shells and works out when they started', () => {
    const output = [
      '  412 01:05 /bin/zsh -c source /Users/me/.claude/shell-snapshots/snapshot-zsh-1.sh && eval sleep 60',
      '  412 2-03:00:01 /bin/zsh -c source /Users/me/.claude/shell-snapshots/snapshot-zsh-1.sh && eval npm test',
      '  412 00:03 node server.js',
    ].join('\n');
    assert.deepEqual(parsePs(output, 1_000_000_000), [
      { parent: 412, started: 1_000_000_000 - 65_000 },
      { parent: 412, started: 1_000_000_000 - ((2 * 24 + 3) * 3600 + 1) * 1000 },
    ]);
  });
});

describe('parseWindows', () => {
  it('reads parent and start time, skipping blank lines', () => {
    assert.deepEqual(parseWindows('16380 1797240000000\r\n\r\n7996 1797240001000\r\n'), [
      { parent: 16380, started: 1797240000000 },
      { parent: 7996, started: 1797240001000 },
    ]);
  });
});
