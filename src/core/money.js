const CURRENCY_RE = /[₹$£€¥₩₽₺₫₦₱₴₸]|\b(?:INR|USD|GBP|EUR|AED|SAR|CAD|AUD)\b/gi;
const MARKER_RE = /\b(CR|DR|CREDIT|DEBIT)\b/i;

/**
 * Parse a bank-statement money value without using floating-point arithmetic
 * for the initial conversion. Returns a number rounded to two decimals.
 */
export function parseMoney(input, { decimalSeparator = 'auto' } = {}) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? roundMoney(input) : null;

  const original = String(input).trim();
  if (!original || /^[-–—\s]+$/.test(original)) return null;

  const numericGroups = original.replace(CURRENCY_RE, '').replace(MARKER_RE, '').match(/\d[\d,.' ]*\d|\d/g) ?? [];
  const separatedGroups = numericGroups.flatMap((group) => group.trim().split(/\s+/)).filter((group) => /\d/.test(group));
  if (separatedGroups.length > 1) return null;

  const markerMatch = original.match(MARKER_RE);
  const marker = markerMatch ? markerMatch[1].toUpperCase() : null;
  const parenthesized = /^\s*\(.*\)\s*$/.test(original);

  let cleaned = original
    .replace(CURRENCY_RE, '')
    .replace(MARKER_RE, '')
    .replace(/[()\s]/g, '')
    .replace(/[−–—]/g, '-');

  if (!/[0-9]/.test(cleaned)) return null;
  cleaned = cleaned.replace(/[^0-9,.'+-]/g, '').replace(/'/g, '');

  let sign = 1;
  if (parenthesized || cleaned.startsWith('-')) sign = -1;
  cleaned = cleaned.replace(/[+-]/g, '');

  const separator = resolveDecimalSeparator(cleaned, decimalSeparator);
  let integerPart = cleaned;
  let fractionPart = '';

  if (separator) {
    const index = cleaned.lastIndexOf(separator);
    integerPart = cleaned.slice(0, index);
    fractionPart = cleaned.slice(index + 1);
  }

  integerPart = integerPart.replace(/[.,]/g, '') || '0';
  fractionPart = fractionPart.replace(/[.,]/g, '').slice(0, 2).padEnd(2, '0');

  if (!/^\d+$/.test(integerPart) || !/^\d{2}$/.test(fractionPart)) return null;

  const cents = Number(integerPart) * 100 + Number(fractionPart);
  if (!Number.isSafeInteger(cents)) return null;

  let value = sign * cents / 100;
  if (marker === 'DR' || marker === 'DEBIT') value = -Math.abs(value);
  if (marker === 'CR' || marker === 'CREDIT') value = Math.abs(value);

  return roundMoney(value);
}

export function extractMoneyTokens(text) {
  const valuePattern = String.raw`(?:[₹$£€]\s*)?\(?[-+]?\d+(?:[,.]\d{2,3})*(?:[,.]\d{1,2})?\)?(?:\s*(?:CR|DR|CREDIT|DEBIT))?`;
  const regex = new RegExp(valuePattern, 'gi');
  const results = [];
  for (const match of String(text).matchAll(regex)) {
    const raw = match[0].trim();
    const value = parseMoney(raw);
    if (value !== null) results.push({ raw, value, index: match.index ?? 0 });
  }
  return results;
}

export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function nearlyEqual(a, b, tolerance = 0.02) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= tolerance;
}

function resolveDecimalSeparator(value, preference) {
  if (preference === '.' || preference === ',') return value.includes(preference) ? preference : null;

  const lastDot = value.lastIndexOf('.');
  const lastComma = value.lastIndexOf(',');

  if (lastDot >= 0 && lastComma >= 0) return lastDot > lastComma ? '.' : ',';
  const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
  if (!sep) return null;

  const digitsAfter = value.length - value.lastIndexOf(sep) - 1;
  const occurrences = value.split(sep).length - 1;

  if (digitsAfter === 1 || digitsAfter === 2) return sep;
  if (occurrences > 1 && digitsAfter === 3) return null;
  if (digitsAfter === 3) return null;
  return sep;
}
