import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DATE_RANGE_PRESETS,
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  normalizeMultiFilter,
  parseLocalFilterDate,
  resolveFilterDateBounds,
  toggleMultiFilterValue
} from '../shared/filterUtils.js';
import * as mobileFilterUtils from '../mobile/src/utils/filterUtils.ts';

test('shared and mobile filterUtils presets, date bounds, and multi-select helpers match', () => {
  assert.deepEqual(mobileFilterUtils.SHORT_DATE_RANGE_PRESETS, SHORT_DATE_RANGE_PRESETS);
  assert.deepEqual(mobileFilterUtils.DATE_RANGE_PRESETS, DATE_RANGE_PRESETS);

  const now = new Date(2026, 11, 6, 14, 30, 0); // Dec 6, 2026 local
  const fy = resolveFilterDateBounds('this_year', now);
  assert.equal(fy.start.getFullYear(), 2026);
  assert.equal(fy.start.getMonth(), 3); // Apr 1
  assert.equal(fy.start.getDate(), 1);
  assert.equal(fy.label, 'FY 2026-27');

  const mobileFy = mobileFilterUtils.resolveFilterDateBounds('this_year', now);
  assert.equal(mobileFy.start?.getTime(), fy.start.getTime());
  assert.equal(mobileFy.end?.getTime(), fy.end.getTime());

  // Custom local YYYY-MM-DD range works without UTC midnight off-by-one bugs
  assert.equal(isDateInFilterRange('2026-12-06', 'custom', '2026-12-06', '2026-12-06', now), true);
  assert.equal(isDateInFilterRange('2026-12-05', 'custom', '2026-12-06', '2026-12-06', now), false);
  assert.equal(
    mobileFilterUtils.isDateInFilterRange('2026-12-06', 'custom', '2026-12-06', '2026-12-06', now),
    true
  );

  // Multi-select toggle and match semantics
  let sel = toggleMultiFilterValue([], 'Cash');
  assert.deepEqual(sel, ['Cash']);
  sel = toggleMultiFilterValue(sel, 'UPI');
  assert.deepEqual(sel, ['Cash', 'UPI']);
  assert.equal(matchesMultiFilter(sel, 'upi'), true);
  assert.equal(matchesMultiFilter(sel, 'Card'), false);
  assert.equal(matchesMultiFilter([], 'Card'), true);
  assert.equal(matchesMultiFilter(['all'], 'Card'), true);
  assert.deepEqual(normalizeMultiFilter(['all', 'ALL', 'Cash', 'Cash']), ['Cash']);

  // Toggle off and reset via 'all'
  sel = toggleMultiFilterValue(sel, 'Cash');
  assert.deepEqual(sel, ['UPI']);
  sel = toggleMultiFilterValue(sel, 'all');
  assert.deepEqual(sel, []);
  assert.equal(parseLocalFilterDate('2026-12-06')?.getDate(), 6);
});
