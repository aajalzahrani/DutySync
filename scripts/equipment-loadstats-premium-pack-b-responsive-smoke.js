const assert = require('node:assert/strict');
let passed = 0;

function scaledReadableWidth(minItemWidth, fontScale = 1) {
  const scale = Math.min(1.3, Math.max(1, fontScale));
  return Math.max(1, minItemWidth) * (1 + ((scale - 1) * 0.65));
}
function columns(containerWidth, gap, minItemWidth, maxColumns, itemCount, fontScale = 1) {
  const readable = scaledReadableWidth(minItemWidth, fontScale);
  const fitting = Math.floor((containerWidth + gap) / (readable + gap));
  return Math.min(Math.max(fitting || 1, 1), Math.min(maxColumns, itemCount));
}
function check(label, actual, expected) {
  assert.equal(actual, expected, `${label}: expected ${expected}, got ${actual}`);
  passed += 1;
  console.log(`PASS ${passed}: ${label}`);
}

// Typical 390px phone after DutySync horizontal content padding is approximately 354px.
check('Equipment tool grid uses two columns on a typical phone', columns(354, 10, 148, 2, 4, 1), 2);
check('Equipment tool grid falls to one column at large font scaling', columns(354, 10, 148, 2, 4, 1.3), 1);
check('Equipment report signals use three columns on a typical phone', columns(354, 8, 94, 3, 6, 1), 3);
check('Equipment readiness protects readability at large font scaling', columns(324, 8, 92, 3, 5, 1.3), 2);
check('Load Stats signal grid uses three columns on a typical phone', columns(354, 10, 104, 3, 3, 1), 3);
check('Load Stats signal grid falls to two columns on a small phone', columns(324, 10, 104, 3, 3, 1), 2);
check('Load Stats signal grid protects readability with larger fonts', columns(354, 10, 104, 3, 3, 1.15), 2);
check('Load Stats area cards remain two columns on a typical phone', columns(354, 10, 134, 2, 6, 1), 2);
check('Load Stats area cards fall to one column with large fonts', columns(324, 10, 134, 2, 6, 1.3), 1);

console.log(`PASS: Equipment + Load Stats Premium Pack B responsive smoke (${passed}/${passed}).`);
