import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Session } from '../sessions';
import { tabLabelMatches, withSilentTabs } from '../tabs';

describe('tabLabelMatches', () => {
  it('matches a full name', () => {
    assert.ok(tabLabelMatches('Add CSV export', 'Add CSV export'));
  });

  it('matches a name Claude Code cut short', () => {
    assert.ok(tabLabelMatches('Migrate the settings pag…', 'Migrate the settings page to the new API'));
  });

  it('matches a duplicate label padded with spaces', () => {
    assert.ok(tabLabelMatches('Add CSV export  ', 'Add CSV export'));
  });

  it('rejects other names and empty labels', () => {
    assert.equal(tabLabelMatches('Add CSV export', 'Add CSV import'), false);
    assert.equal(tabLabelMatches('Migrate the settings pag…', 'Migrate the docs'), false);
    assert.equal(tabLabelMatches('…', 'Anything'), false);
    assert.equal(tabLabelMatches('', 'Anything'), false);
  });
});

describe('withSilentTabs', () => {
  const running = (title: string): Session => ({ id: `id-${title}`, state: 'idle', since: 1, title, cwd: '/repo' });

  it('adds the tabs without a running session, after the sessions', () => {
    const rows = withSilentTabs([running('Migrate the settings page to the new API')], ['Migrate the settings pag\u2026', 'Add CSV export']);
    assert.deepEqual(
      rows.map((r) => [r.id, r.state, r.tabOnly ?? false]),
      [
        ['id-Migrate the settings page to the new API', 'idle', false],
        ['tab:Add CSV export', 'inactive', true],
      ],
    );
  });

  it('matches a renamed tab to its session through the new name', () => {
    assert.deepEqual(withSilentTabs([running('extension')], ['extension']).length, 1);
  });

  it('skips new tabs without a name', () => {
    assert.deepEqual(withSilentTabs([], ['Claude Code']), []);
  });
});
