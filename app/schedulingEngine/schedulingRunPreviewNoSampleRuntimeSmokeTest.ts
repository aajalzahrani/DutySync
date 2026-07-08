import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling run preview no-sample runtime smoke test failed: ${message}`);
  }
}

export function runSchedulingRunPreviewNoSampleRuntimeSmokeTest(): void {
  const screenPath = resolve(process.cwd(), 'app', 'SchedulingRunPreviewScreen.tsx');
  const source = readFileSync(screenPath, 'utf8');

  assert(
    !source.includes('buildSchedulingRealDataBridgeSamplePreviewViewModel'),
    'SchedulingRunPreviewScreen must not import or call the sample preview builder.',
  );
  assert(!source.includes('Employee 001'), 'SchedulingRunPreviewScreen must not contain dummy Employee 001.');
  assert(!source.includes('Employee 002'), 'SchedulingRunPreviewScreen must not contain dummy Employee 002.');
  assert(!source.includes('Employee 003'), 'SchedulingRunPreviewScreen must not contain dummy Employee 003.');
}
