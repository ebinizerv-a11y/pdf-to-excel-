const MONTHS = new Map([
  ['jan', 1], ['january', 1], ['feb', 2], ['february', 2],
  ['mar', 3], ['march', 3], ['apr', 4], ['april', 4],
  ['may', 5], ['jun', 6], ['june', 6], ['jul', 7], ['july', 7],
  ['aug', 8], ['august', 8], ['sep', 9], ['sept', 9], ['september', 9],
  ['oct', 10], ['october', 10], ['nov', 11], ['november', 11],
  ['dec', 12], ['december', 12],
]);

const DATE_PATTERNS = [
  /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/,
  /\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/,
  /\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}\b/,
];

export function findDate(text, options = {}) {
  const source = String(text);
  for (const pattern of DATE_PATTERNS) {
    const match = source.match(pattern);
    if (!match) continue;
    const parsed = parseDate(match[0], options);
    if (parsed) return { ...parsed, raw: match[0], index: match.index ?? 0 };
  }
  return null;
}

export function parseDate(input, { dateFormat = 'auto', dayFirst = true, pivotYear = 70 } = {}) {
  const raw = String(input).trim().replace(/\s+/g, ' ');
  let year;
  let month;
  let day;

  const named = raw.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})$/);
  if (named) {
    day = Number(named[1]);
    month = MONTHS.get(named[2].toLowerCase());
    year = normalizeYear(Number(named[3]), pivotYear);
  } else {
    const parts = raw.split(/[/-]/).map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;

    const normalizedFormat = dateFormat.toUpperCase();
    if (normalizedFormat === 'YYYY-MM-DD' || parts[0] > 31) {
      [year, month, day] = parts;
    } else if (normalizedFormat === 'MM/DD/YYYY') {
      [month, day, year] = parts;
    } else if (normalizedFormat === 'DD/MM/YYYY' || normalizedFormat === 'DD-MM-YYYY') {
      [day, month, year] = parts;
    } else if (parts[0] > 12) {
      [day, month, year] = parts;
    } else if (parts[1] > 12) {
      [month, day, year] = parts;
    } else if (dayFirst) {
      [day, month, year] = parts;
    } else {
      [month, day, year] = parts;
    }
    year = normalizeYear(year, pivotYear);
  }

  if (!isValidDateParts(year, month, day)) return null;
  return {
    iso: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    year,
    month,
    day,
  };
}

export function compareIsoDates(a, b) {
  return String(a).localeCompare(String(b));
}

function normalizeYear(year, pivotYear) {
  if (year >= 100) return year;
  return year >= pivotYear ? 1900 + year : 2000 + year;
}

function isValidDateParts(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
