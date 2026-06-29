import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, findDate } from '../src/core/dates.js';

test('parseDate handles Indian and ISO formats', () => {
  assert.equal(parseDate('25/06/2026').iso, '2026-06-25');
  assert.equal(parseDate('2026-06-25').iso, '2026-06-25');
  assert.equal(parseDate('25 Jun 2026').iso, '2026-06-25');
  assert.equal(parseDate('06/25/2026', { dateFormat: 'MM/DD/YYYY' }).iso, '2026-06-25');
});

test('findDate returns its position', () => {
  const result = findDate('Txn 25/06/2026 coffee');
  assert.equal(result.iso, '2026-06-25');
  assert.equal(result.index, 4);
});
