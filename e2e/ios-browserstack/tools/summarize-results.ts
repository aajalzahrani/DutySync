import fs from 'node:fs/promises';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const runId = process.argv[2] || process.env.BROWSERSTACK_RUN_ID || 'run';
const evidenceRoot = path.join(projectRoot, 'docs', 'audits', 'ios', 'evidence', 'browserstack', runId);

async function resultFiles(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return resultFiles(fullPath);
    return entry.name === 'result.json' ? [fullPath] : [];
  }));
  return nested.flat();
}

const files = await resultFiles(evidenceRoot);
const records = await Promise.all(files.map(async (file) => JSON.parse(await fs.readFile(file, 'utf8'))));
const summary = {
  generatedAt: new Date().toISOString(),
  total: records.length,
  passed: records.filter((record) => record.result === 'PASS').length,
  failed: records.filter((record) => record.result === 'FAIL').length,
  sessions: [...new Set(records.map((record) => record.browserStackSessionLink))],
  records,
};
const output = path.resolve(import.meta.dirname, '..', 'reports', 'wave0-summary.json');
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({
  total: summary.total,
  passed: summary.passed,
  failed: summary.failed,
  sessions: summary.sessions.length,
  output,
}, null, 2));
