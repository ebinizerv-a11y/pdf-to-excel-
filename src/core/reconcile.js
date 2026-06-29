import { nearlyEqual, roundMoney } from './money.js';

export function analyseTransactions(transactions) {
  const duplicates = findDuplicates(transactions);
  const chronological = scoreDirection(transactions);
  const reverse = scoreDirection([...transactions].reverse());
  const best = reverse.matched > chronological.matched ? { ...reverse, direction: 'descending' } : { ...chronological, direction: 'ascending' };

  return {
    direction: best.direction,
    checkedTransitions: best.checked,
    matchedTransitions: best.matched,
    mismatchCount: best.mismatches.length,
    reconciliationRate: best.checked ? best.matched / best.checked : null,
    mismatches: best.mismatches,
    duplicates,
  };
}

export function findDuplicates(transactions) {
  const seen = new Map();
  const duplicates = [];

  transactions.forEach((txn, index) => {
    const key = [txn.date, normalize(txn.description), txn.type, txn.amount, txn.balance].join('|');
    if (seen.has(key)) duplicates.push({ firstIndex: seen.get(key), duplicateIndex: index, key });
    else seen.set(key, index);
  });

  return duplicates;
}

function scoreDirection(transactions) {
  let checked = 0;
  let matched = 0;
  const mismatches = [];

  for (let i = 1; i < transactions.length; i += 1) {
    const previous = transactions[i - 1];
    const current = transactions[i];
    if (!Number.isFinite(previous.balance) || !Number.isFinite(current.balance)) continue;
    if (!Number.isFinite(current.amount) || current.type === 'unknown') continue;

    checked += 1;
    const movement = current.type === 'credit' ? Math.abs(current.amount) : -Math.abs(current.amount);
    const expected = roundMoney(previous.balance + movement);
    if (nearlyEqual(expected, current.balance, 0.05)) matched += 1;
    else {
      mismatches.push({
        index: i,
        date: current.date,
        expectedBalance: expected,
        actualBalance: current.balance,
        variance: roundMoney(current.balance - expected),
      });
    }
  }

  return { checked, matched, mismatches };
}

function normalize(value) {
  return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}
