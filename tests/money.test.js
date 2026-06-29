import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney } from '../src/core/money.js';

const cases = [
  ['₹1,23,456.78', 123456.78],
  ['1,234.56 CR', 1234.56],
  ['1,234.56 DR', -1234.56],
  ['(1,234.56)', -1234.56],
  ['1.234,56', 1234.56],
  ['500', 500],
  ['—', null],
];

test('parseMoney supports common bank formats', () => {
  for (const [input, expected] of cases) assert.equal(parseMoney(input), expected, input);
});
