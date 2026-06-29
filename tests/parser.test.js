import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStatement } from '../src/core/parser.js';

const statement = `
Date        Description                              Amount       Balance
01/06/2026  OPENING BALANCE                                       50,000.00 CR
02/06/2026  UPI/COFFEE SHOP                          250.00 DR    49,750.00 CR
03/06/2026  NEFT/SALARY                           25,000.00 CR    74,750.00 CR
04/06/2026  ATM CASH WITHDRAWAL                    5,000.00 DR    69,750.00 CR
05/06/2026  IMPS/REFUND                            1,200.00 CR    70,950.00 CR
`;

test('parseStatement extracts and classifies transactions', () => {
  const result = parseStatement(statement, { dateFormat: 'DD/MM/YYYY', minConfidence: 0.2 });
  const operational = result.transactions;
  assert.equal(result.statementInfo.openingBalance, 50000);
  assert.equal(operational.length, 4);
  assert.deepEqual(operational.map((txn) => txn.type), ['debit', 'credit', 'debit', 'credit']);
  assert.deepEqual(operational.map((txn) => txn.amount), [250, 25000, 5000, 1200]);
  assert.deepEqual(operational.map((txn) => txn.balance), [49750, 74750, 69750, 70950]);
});

test('balance analysis recognises consistent transitions', () => {
  const result = parseStatement(statement, { minConfidence: 0.2 });
  assert.ok(result.analysis.reconciliationRate === null || result.analysis.reconciliationRate >= 0.75);
});

test('multiline descriptions are joined', () => {
  const result = parseStatement(`Date Description Amount Balance\n01/06/2026 CARD PURCHASE 100.00 DR 900.00 CR\nMERCHANT NAME`, { minConfidence: 0.2 });
  assert.match(result.transactions[0].description, /MERCHANT NAME/i);
});

test('descending statements infer unknown type from the next older balance', () => {
  const result = parseStatement(`05/06/2026 REFUND 1,200.00 70,950.00\n04/06/2026 ATM 5,000.00 DR 69,750.00\n03/06/2026 SALARY 25,000.00 CR 74,750.00`, { minConfidence: 0.2 });
  assert.equal(result.transactions[0].type, 'credit');
});
