const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(process.cwd());
const filename = path.join(ROOT, 'app', 'layout', 'responsiveLayout.ts');
const source = fs.readFileSync(filename, 'utf8');
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  fileName: filename,
}).outputText;
const moduleBox = { exports: {} };
const wrapper = new vm.Script(`(function(exports, require, module){${output}\n})`, { filename }).runInThisContext();
wrapper(moduleBox.exports, require, moduleBox);
const { getResponsiveColumnCount } = moduleBox.exports;
let checks = 0;
function check(value, message) { checks += 1; assert.ok(value, message); console.log(`PASS ${checks}: ${message}`); }

// Widths below model the inner surface widths after current audited screen padding.
check(getResponsiveColumnCount({ containerWidth: 318, gap: 8, minItemWidth: 92, maxColumns: 3, itemCount: 3, fontScale: 1 }) === 3,
  'Calendar month signals use 3 columns on a typical 390px phone.');
check(getResponsiveColumnCount({ containerWidth: 248, gap: 8, minItemWidth: 92, maxColumns: 3, itemCount: 3, fontScale: 1 }) === 2,
  'Calendar month signals fall back to 2 columns on a small phone.');
check(getResponsiveColumnCount({ containerWidth: 318, gap: 8, minItemWidth: 92, maxColumns: 3, itemCount: 3, fontScale: 1.3 }) === 2,
  'Calendar month signals protect readability at large font scaling.');
check(getResponsiveColumnCount({ containerWidth: 322, gap: 9, minItemWidth: 96, maxColumns: 3, itemCount: 3, fontScale: 1 }) === 3,
  'Selected Day uses 3 compact signals when space supports it.');
check(getResponsiveColumnCount({ containerWidth: 252, gap: 9, minItemWidth: 96, maxColumns: 3, itemCount: 3, fontScale: 1 }) === 2,
  'Selected Day falls back to 2 signals per row on small phones.');
check(getResponsiveColumnCount({ containerWidth: 354, gap: 10, minItemWidth: 100, maxColumns: 3, itemCount: 5, fontScale: 1 }) === 3,
  'Personnel File uses 3 columns on a typical 390px phone.');
check(getResponsiveColumnCount({ containerWidth: 284, gap: 10, minItemWidth: 100, maxColumns: 3, itemCount: 5, fontScale: 1 }) === 2,
  'Personnel File falls back to 2 columns on a small phone.');
check(getResponsiveColumnCount({ containerWidth: 354, gap: 10, minItemWidth: 100, maxColumns: 3, itemCount: 5, fontScale: 1.3 }) === 2,
  'Personnel File protects readability at large font scaling.');
console.log(`PASS: Calendar + Personnel Premium Pack A responsive smoke (${checks}/${checks}).`);
