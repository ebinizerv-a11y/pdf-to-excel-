import test from 'node:test';
import assert from 'node:assert/strict';
import { safeSpreadsheetText, transactionsToCsv } from '../src/core/csv.js';

test('spreadsheet formula injection is neutralised', () => {
  assert.equal(safeSpreadsheetText('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
  const csv = transactionsToCsv([{ date: '2026-01-01', valueDate: null, description: '=1+1', reference: '', type: 'credit', amount: 1, balance: 1, confidence: 1, sourceLine: 1 }]);
  assert.match(csv, /'=1\+1/);
});
