import test from 'node:test';
import assert from 'node:assert/strict';

// Keep PDF layout logic separately testable without loading browser-only PDF.js.
function reconstruct(items, yTolerance = 2.5, minColumnGap = 12) {
  const normalized = items.map((item) => ({ ...item })).sort((a, b) => (Math.abs(b.y - a.y) > yTolerance ? b.y - a.y : a.x - b.x));
  const groups = [];
  for (const item of normalized) {
    let line = groups.find((candidate) => Math.abs(candidate.y - item.y) <= yTolerance);
    if (!line) { line = { y: item.y, items: [] }; groups.push(line); }
    line.items.push(item);
  }
  return groups.sort((a, b) => b.y - a.y).map((group) => {
    let end = null;
    const chunks = [];
    for (const item of group.items.sort((a, b) => a.x - b.x)) {
      if (end !== null) chunks.push(item.x - end >= minColumnGap ? '\t' : ' ');
      chunks.push(item.text);
      end = item.x + item.width;
    }
    return chunks.join('');
  });
}

test('layout reconstruction preserves wide column gaps', () => {
  const lines = reconstruct([
    { text: '01/06/2026', x: 10, y: 100, width: 55 },
    { text: 'COFFEE', x: 80, y: 100.8, width: 40 },
    { text: '250.00', x: 180, y: 100, width: 38 },
  ]);
  assert.equal(lines[0], '01/06/2026\tCOFFEE\t250.00');
});
