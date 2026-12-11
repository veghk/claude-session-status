import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { tabLabelMatches } from '../tabs';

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
