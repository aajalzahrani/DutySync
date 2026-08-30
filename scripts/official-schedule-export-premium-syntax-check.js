const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let ts;
try {
  ts = require(path.join(root, 'node_modules', 'typescript'));
} catch (firstError) {
  try {
    ts = require('typescript');
  } catch (secondError) {
    console.error('FAIL: TypeScript package is unavailable. Run npm install in the project before installing this patch.');
    process.exit(1);
  }
}

const files = [
  'app/officialScheduleExport.ts',
  'app/OfficialScheduleExportModal.tsx',
  'app/components/DutySyncDateRangeCalendar.tsx',
];

let failed = false;
for (const relative of files) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    console.error(`FAIL: missing ${relative}`);
    failed = true;
    continue;
  }
  const source = fs.readFileSync(file, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  if (errors.length) {
    failed = true;
    console.error(`FAIL syntax: ${relative}`);
    for (const error of errors) {
      const message = ts.flattenDiagnosticMessageText(error.messageText, '\n');
      if (error.file && typeof error.start === 'number') {
        const pos = error.file.getLineAndCharacterOfPosition(error.start);
        console.error(`  ${pos.line + 1}:${pos.character + 1} ${message}`);
      } else {
        console.error(`  ${message}`);
      }
    }
  } else {
    console.log(`PASS syntax: ${relative}`);
  }
}

if (failed) process.exit(1);
console.log('PASS: OFFICIAL SCHEDULE EXPORT PREMIUM SYNTAX CHECK');
