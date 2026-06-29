import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { buildXlsx } from '../src/export/exportExcel.js';

test('XLSX writer creates a valid Office Open XML package structure', () => {
  const bytes = buildXlsx({
    transactions: [{ date: '2026-06-01', valueDate: null, description: '=SAFE', reference: null, type: 'credit', amount: 100, balance: 1100, confidence: 0.95, sourceLine: 2 }],
    stats: { count: 1, totalCredits: 100, totalDebits: 0, netMovement: 100, unknownAmount: 0, firstBalance: 1100, lastBalance: 1100 },
    statementInfo: { openingBalance: 1000, closingBalance: 1100 },
    analysis: { direction: 'ascending', checkedTransitions: 1, reconciliationRate: 1, duplicates: [], mismatches: [] },
    warnings: [],
    rawText: '01/06/2026 =SAFE 100.00 CR 1,100.00 CR',
  });
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const files = unzipSync(bytes);
  for (const required of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(files[required], required);
  const workbook = strFromU8(files['xl/workbook.xml']);
  assert.match(workbook, /Transactions/);
  const transactions = strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.match(transactions, /&apos;=SAFE/);
});
