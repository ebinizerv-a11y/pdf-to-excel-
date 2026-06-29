import { findDate } from './dates.js';
import { extractMoneyTokens, nearlyEqual, parseMoney, roundMoney } from './money.js';
import { analyseTransactions } from './reconcile.js';

const HEADER_TERMS = {
  date: ['date', 'txn date', 'transaction date', 'posting date'],
  valueDate: ['value date', 'val date'],
  description: ['description', 'narration', 'particulars', 'remarks', 'details', 'transaction details'],
  reference: ['reference', 'ref no', 'chq no', 'cheque no', 'utr'],
  debit: ['debit', 'withdrawal', 'withdrawals', 'dr amount', 'paid out'],
  credit: ['credit', 'deposit', 'deposits', 'cr amount', 'paid in'],
  amount: ['amount', 'txn amount', 'transaction amount'],
  type: ['type', 'dr/cr', 'cr/dr'],
  balance: ['balance', 'closing balance', 'available balance'],
};

const CREDIT_WORDS = /\b(?:credit|credited|deposit|salary|refund|interest|cashback|reversal|received|inward|neft\s*cr|imps\s*cr|upi\s*cr)\b/i;
const DEBIT_WORDS = /\b(?:debit|debited|withdrawal|purchase|payment|charges?|fee|emi|atm|outward|neft\s*dr|imps\s*dr|upi\s*dr|pos)\b/i;
const CR_MARKER = /(?:\bCR\b|\bCREDIT\b)/i;
const DR_MARKER = /(?:\bDR\b|\bDEBIT\b)/i;

export function parseStatement(text, options = {}) {
  const settings = {
    dateFormat: options.dateFormat ?? 'auto',
    dayFirst: options.dayFirst ?? true,
    decimalSeparator: options.decimalSeparator ?? 'auto',
    minConfidence: options.minConfidence ?? 0.35,
  };

  const normalizedText = normalizeText(text);
  const rawLines = normalizedText.split('\n');
  const lines = rawLines.map((raw, index) => ({ raw, lineNumber: index + 1 })).filter((line) => line.raw.trim());
  const schema = detectHeaderSchema(lines);
  const rows = assembleRows(lines, settings);
  const transactions = [];
  const warnings = [];
  const statementInfo = { openingBalance: null, closingBalance: null };

  for (const row of rows) {
    const parsed = schema
      ? parseStructuredRow(row, schema, settings)
      : parseFallbackRow(row, settings);

    if (!parsed) continue;
    if (parsed.confidence < settings.minConfidence) {
      warnings.push({ code: 'LOW_CONFIDENCE_SKIPPED', line: row.lineNumber, message: `Skipped a low-confidence row at line ${row.lineNumber}.`, raw: row.raw });
      continue;
    }

    if (/\bopening\s+balance\b/i.test(parsed.description)) {
      statementInfo.openingBalance = parsed.balance ?? parsed.amount;
      continue;
    }
    if (/\bclosing\s+balance\b/i.test(parsed.description)) {
      statementInfo.closingBalance = parsed.balance ?? parsed.amount;
      continue;
    }

    transactions.push(parsed);
  }

  inferUnknownTypesFromBalances(transactions, statementInfo);
  const analysis = analyseTransactions(transactions);

  if (!schema) warnings.push({ code: 'HEADER_NOT_DETECTED', message: 'No reliable column header was detected. Fallback parsing was used.' });
  if (analysis.mismatchCount) warnings.push({ code: 'BALANCE_MISMATCH', message: `${analysis.mismatchCount} balance transition(s) could not be reconciled.` });
  if (analysis.duplicates.length) warnings.push({ code: 'DUPLICATES', message: `${analysis.duplicates.length} possible duplicate transaction(s) detected.` });
  if (transactions.some((txn) => txn.type === 'unknown')) warnings.push({ code: 'UNKNOWN_TYPE', message: 'Some transaction types could not be determined. Review them before relying on totals.' });

  return {
    transactions,
    warnings,
    schema,
    analysis,
    statementInfo,
    stats: calculateStats(transactions),
    rawText: normalizedText,
  };
}

export function calculateStats(transactions) {
  let totalCredits = 0;
  let totalDebits = 0;
  let unknownAmount = 0;

  for (const txn of transactions) {
    if (txn.type === 'credit') totalCredits += Math.abs(txn.amount);
    else if (txn.type === 'debit') totalDebits += Math.abs(txn.amount);
    else unknownAmount += Math.abs(txn.amount);
  }

  const balances = transactions.map((txn) => txn.balance).filter(Number.isFinite);
  return {
    count: transactions.length,
    totalCredits: roundMoney(totalCredits),
    totalDebits: roundMoney(totalDebits),
    netMovement: roundMoney(totalCredits - totalDebits),
    unknownAmount: roundMoney(unknownAmount),
    firstBalance: balances.length ? balances[0] : null,
    lastBalance: balances.length ? balances.at(-1) : null,
  };
}

export function detectHeaderSchema(lines) {
  let best = null;

  for (const line of lines.slice(0, 80)) {
    const cells = splitColumns(line.raw);
    if (cells.length < 3) continue;

    const map = {};
    cells.forEach((cell, index) => {
      const normalized = normalizeHeader(cell);
      for (const [field, terms] of Object.entries(HEADER_TERMS)) {
        if (terms.some((term) => normalized === term || normalized.includes(term))) {
          if (map[field] === undefined) map[field] = index;
        }
      }
    });

    const score = ['date', 'description', 'balance'].filter((field) => map[field] !== undefined).length * 2
      + ['debit', 'credit', 'amount', 'type', 'valueDate', 'reference'].filter((field) => map[field] !== undefined).length;

    if (score >= 6 && (!best || score > best.score)) {
      best = { headerLine: line.lineNumber, cells, map, score };
    }
  }

  return best;
}

function assembleRows(lines, settings) {
  const rows = [];
  let current = null;

  for (const line of lines) {
    const date = findDate(line.raw, settings);
    const startsWithDate = date && line.raw.slice(0, date.index).trim().length <= 4;

    if (startsWithDate) {
      if (current) rows.push(current);
      current = { raw: line.raw.trim(), lineNumber: line.lineNumber, continuationLines: [] };
    } else if (current && isLikelyContinuation(line.raw)) {
      current.continuationLines.push(line.raw.trim());
      current.raw += ` ${line.raw.trim()}`;
    }
  }

  if (current) rows.push(current);
  return rows;
}

function parseStructuredRow(row, schema, settings) {
  if (row.lineNumber <= schema.headerLine) return null;
  const cells = splitColumns(row.raw);
  const { map } = schema;
  const requiredCellCount = Math.max(...Object.values(map)) + 1;
  if (cells.length < requiredCellCount) return parseFallbackRow(row, settings);
  const dateCell = cells[map.date] ?? row.raw;
  const date = findDate(dateCell, settings) ?? findDate(row.raw, settings);
  if (!date) return null;

  const debit = map.debit !== undefined ? absoluteOrNull(parseMoney(cells[map.debit], settings)) : null;
  const credit = map.credit !== undefined ? absoluteOrNull(parseMoney(cells[map.credit], settings)) : null;
  const genericAmount = map.amount !== undefined ? parseMoney(cells[map.amount], settings) : null;
  const balance = map.balance !== undefined ? parseMoney(cells[map.balance], settings) : null;
  const typeCell = map.type !== undefined ? cells[map.type] : '';

  let type = 'unknown';
  let amount = null;
  if (debit !== null && credit === null) { type = 'debit'; amount = debit; }
  else if (credit !== null && debit === null) { type = 'credit'; amount = credit; }
  else if (genericAmount !== null) {
    amount = Math.abs(genericAmount);
    type = classifyType(`${typeCell} ${row.raw}`, genericAmount).type;
  }

  if (amount === null) return parseFallbackRow(row, settings);

  const description = cleanDescription(
    cells[map.description] ?? removeKnownTokens(row.raw, [date.raw, cells[map.debit], cells[map.credit], cells[map.amount], cells[map.balance]])
  );
  const valueDate = map.valueDate !== undefined ? findDate(cells[map.valueDate] ?? '', settings)?.iso ?? null : null;
  const reference = map.reference !== undefined ? cleanDescription(cells[map.reference] ?? '') : null;
  const confidence = confidenceScore({ date: date.iso, amount, balance, type, schema: true, description });

  return createTransaction({ date: date.iso, valueDate, description, reference, type, amount, balance, confidence, row });
}

function parseFallbackRow(row, settings) {
  const date = findDate(row.raw, settings);
  if (!date) return null;

  let withoutDates = `${row.raw.slice(0, date.index)} ${row.raw.slice(date.index + date.raw.length)}`.trim();
  const possibleValueDate = findDate(withoutDates, settings);
  let valueDate = null;
  if (possibleValueDate && withoutDates.slice(0, possibleValueDate.index).trim().length <= 4) {
    valueDate = possibleValueDate.iso;
    withoutDates = `${withoutDates.slice(0, possibleValueDate.index)} ${withoutDates.slice(possibleValueDate.index + possibleValueDate.raw.length)}`.trim();
  }

  const tokens = extractMoneyTokens(withoutDates);
  if (!tokens.length) return null;

  let balance = null;
  let amountToken = tokens.at(-1);
  let classificationText = withoutDates;
  if (tokens.length >= 2) {
    const balanceToken = tokens.at(-1);
    balance = balanceToken.value;
    amountToken = tokens.at(-2);
    classificationText = `${withoutDates.slice(0, balanceToken.index)} ${withoutDates.slice(balanceToken.index + balanceToken.raw.length)}`;
  }

  const amountClassification = classifyType(amountToken.raw, amountToken.value);
  const classification = amountClassification.type !== 'unknown'
    ? amountClassification
    : classifyType(classificationText, amountToken.value);
  const amount = Math.abs(amountToken.value);

  let descriptionSource = withoutDates;
  for (const token of [...tokens].sort((a, b) => b.index - a.index)) {
    descriptionSource = `${descriptionSource.slice(0, token.index)} ${descriptionSource.slice(token.index + token.raw.length)}`;
  }
  const description = cleanDescription(descriptionSource.replace(/\b(?:CR|DR|CREDIT|DEBIT)\b/gi, ' '));
  const confidence = confidenceScore({ date: date.iso, amount, balance, type: classification.type, schema: false, description, explicitType: classification.explicit });

  return createTransaction({
    date: date.iso,
    valueDate,
    description,
    reference: extractReference(description),
    type: classification.type,
    amount,
    balance,
    confidence,
    row,
  });
}

function classifyType(text, signedAmount = null) {
  const source = String(text);
  const hasCr = CR_MARKER.test(source);
  const hasDr = DR_MARKER.test(source);
  if (hasCr && !hasDr) return { type: 'credit', explicit: true };
  if (hasDr && !hasCr) return { type: 'debit', explicit: true };
  if (Number.isFinite(signedAmount) && signedAmount < 0) return { type: 'debit', explicit: true };
  if (CREDIT_WORDS.test(source) && !DEBIT_WORDS.test(source)) return { type: 'credit', explicit: false };
  if (DEBIT_WORDS.test(source) && !CREDIT_WORDS.test(source)) return { type: 'debit', explicit: false };
  return { type: 'unknown', explicit: false };
}

function inferUnknownTypesFromBalances(transactions, statementInfo = {}) {
  if (!transactions.length) return;

  const openingBalance = statementInfo.openingBalance;
  const first = transactions[0];
  if (first.type === 'unknown' && Number.isFinite(openingBalance) && Number.isFinite(first.balance)) {
    applyBalanceInference(first, roundMoney(first.balance - openingBalance));
  }

  if (transactions.length < 2) return;
  const descending = transactions[0].date > transactions.at(-1).date;

  if (descending) {
    for (let i = 0; i < transactions.length - 1; i += 1) {
      const current = transactions[i];
      const older = transactions[i + 1];
      if (current.type !== 'unknown') continue;
      if (!Number.isFinite(current.balance) || !Number.isFinite(older.balance)) continue;
      const movement = roundMoney(current.balance - older.balance);
      applyBalanceInference(current, movement);
    }
    return;
  }

  for (let i = 1; i < transactions.length; i += 1) {
    const previous = transactions[i - 1];
    const current = transactions[i];
    if (current.type !== 'unknown') continue;
    if (!Number.isFinite(previous.balance) || !Number.isFinite(current.balance)) continue;
    const movement = roundMoney(current.balance - previous.balance);
    applyBalanceInference(current, movement);
  }
}

function applyBalanceInference(transaction, movement) {
  if (!nearlyEqual(Math.abs(movement), Math.abs(transaction.amount), 0.05)) return;
  transaction.type = movement >= 0 ? 'credit' : 'debit';
  transaction.confidence = Math.min(1, roundMoney(transaction.confidence + 0.2));
  transaction.inferredFromBalance = true;
}

function createTransaction({ date, valueDate, description, reference, type, amount, balance, confidence, row }) {
  return {
    id: `${row.lineNumber}-${date}-${Math.abs(amount)}`,
    date,
    valueDate,
    description: description || '(description unavailable)',
    reference,
    type,
    amount: roundMoney(Math.abs(amount)),
    balance: Number.isFinite(balance) ? roundMoney(balance) : null,
    confidence: Math.max(0, Math.min(1, roundMoney(confidence))),
    sourceLine: row.lineNumber,
    raw: row.raw,
    inferredFromBalance: false,
  };
}

function confidenceScore({ date, amount, balance, type, schema, description, explicitType = false }) {
  let score = 0;
  if (date) score += 0.25;
  if (Number.isFinite(amount)) score += 0.25;
  if (Number.isFinite(balance)) score += 0.15;
  if (type !== 'unknown') score += explicitType ? 0.2 : 0.12;
  if (schema) score += 0.12;
  if (description && description.length >= 3) score += 0.08;
  return score;
}

export function splitColumns(line) {
  const source = String(line).trim();
  const tabbed = source.split(/\t+/).map((cell) => cell.trim()).filter(Boolean);
  if (tabbed.length >= 3) return tabbed;
  return source.split(/\s{2,}/).map((cell) => cell.trim()).filter(Boolean);
}

function cleanDescription(value) {
  return String(value ?? '')
    .replace(/^[|,:;\-\s]+|[|,:;\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractReference(description) {
  const match = String(description).match(/\b(?:UTR|REF|RRN|TXN|CHEQUE|CHQ)[\s:/#-]*([A-Z0-9-]{5,})\b/i);
  return match ? match[1] : null;
}

function removeKnownTokens(text, values) {
  let result = String(text);
  for (const value of values.filter(Boolean)) result = result.replace(String(value), ' ');
  return result;
}

function isLikelyContinuation(line) {
  const text = String(line).trim();
  if (!text || text.length > 240) return false;
  if (/^(?:page|statement|account|date\s+description)/i.test(text)) return false;
  return !findDate(text);
}

function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \f\v]+$/gm, '')
    .replace(/\n{4,}/g, '\n\n\n');
}

function normalizeHeader(value) {
  return String(value).toLowerCase().replace(/[^a-z/ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function absoluteOrNull(value) {
  return value === null ? null : Math.abs(value);
}
