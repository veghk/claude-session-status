import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Session } from '../sessions';
import { tabLabelMatches, withOpenTabs } from '../tabs';

describe('tabLabelMatches', () => {
  it('matches a full title', () => {
    assert.ok(tabLabelMatches('Add CSV export', 'Add CSV export'));
  });

  it('matches a title Claude Code cut short', () => {
    assert.ok(tabLabelMatches('Migrate the settings pag…', 'Migrate the settings page to the new API'));
  });

  it('matches a duplicate label padded with spaces', () => {
    assert.ok(tabLabelMatches('Add CSV export  ', 'Add CSV export'));
  });

  it('rejects other titles and empty labels', () => {
    assert.equal(tabLabelMatches('Add CSV export', 'Add CSV import'), false);
    assert.equal(tabLabelMatches('Migrate the settings pag…', 'Migrate the docs'), false);
    assert.equal(tabLabelMatches('…', 'Anything'), false);
    assert.equal(tabLabelMatches('', 'Anything'), false);
  });
});

describe('withOpenTabs', () => {
  const session: Session = { id: 's1', state: 'working', since: 5, title: 'Migrate the settings page to the new API', cwd: '/repo' };

  it('adds the tabs no session reports for, after the sessions', () => {
    const rows = withOpenTabs([session], ['Migrate the settings pag\u2026', 'Add CSV export', 'Add CSV export ']);
    assert.deepEqual(
      rows.map((r) => [r.id, r.state, r.title]),
      [
        ['s1', 'working', session.title],
        ['tab:Add CSV export', 'inactive', 'Add CSV export'],
        ['tab:Add CSV export ', 'inactive', 'Add CSV export'],
      ],
    );
    assert.equal(rows[1].tabOnly, true);
  });

  it('changes nothing without silent tabs', () => {
    assert.deepEqual(withOpenTabs([session], []), [session]);
    assert.deepEqual(withOpenTabs([session], ['Claude Code']), [session]);
  });
});
