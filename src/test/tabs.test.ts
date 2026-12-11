import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { tabLabelMatches } from '../tabs';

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
