import fs from 'node:fs/promises';
import path from 'node:path';
import { browser } from '@wdio/globals';
import { IOS_DEVICE_MATRIX } from '../config/devices.js';
import { wave0CaseFromTitle } from '../config/wave0-cases.js';

type TestResult = {
  error?: Error;
  passed: boolean;
  duration?: number;
  retries?: { attempts?: number; limit?: number };
};

function safeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'test';
}

function capabilityValue(name: string): string {
  const capabilities = browser.capabilities as Record<string, unknown>;
  const options = (capabilities['bstack:options'] || {}) as Record<string, unknown>;
  return String(options[name] || capabilities[`appium:${name}`] || capabilities[name] || '');
}

export async function captureTestEvidence(testTitle: string, result: TestResult): Promise<void> {
  const testCase = wave0CaseFromTitle(testTitle);
  const deviceName = capabilityValue('deviceName') || 'unknown-device';
  const configuredDevice = IOS_DEVICE_MATRIX.find((device) => device.deviceName === deviceName);
  const osVersion = capabilityValue('osVersion')
    || capabilityValue('platformVersion')
    || configuredDevice?.osVersion
    || 'unknown-ios';
  const testId = testCase?.id || safeName(testTitle);
  const runId = safeName(process.env.BROWSERSTACK_RUN_ID || 'run');
  const projectRoot = process.env.DUTYSYNC_PROJECT_ROOT || path.resolve(process.cwd(), '..', '..');
  const evidenceDirectory = path.join(
    projectRoot,
    'docs',
    'audits',
    'ios',
    'evidence',
    'browserstack',
    runId,
    safeName(`${deviceName}-ios-${osVersion}`),
    testId,
  );
  await fs.mkdir(evidenceDirectory, { recursive: true });

  const screenshotName = result.passed ? 'passed.png' : 'failed.png';
  await browser.saveScreenshot(path.join(evidenceDirectory, screenshotName)).catch(() => undefined);
  if (!result.passed) {
    const source = await browser.getPageSource().catch(() => '');
    if (source) {
      await fs.writeFile(path.join(evidenceDirectory, 'page-source.xml'), source, 'utf8');
    }
  }

  const sessionId = browser.sessionId;
  const sessionLink = `https://automate.browserstack.com/dashboard/v2/sessions/${sessionId}`;
  const record = {
    testId,
    testName: testCase?.name || testTitle,
    runtimeIds: testCase?.runtimeIds || [],
    deviceModel: deviceName,
    iosVersion: osVersion,
    easBuildId: 'd6dc03ff-d32c-4234-bb20-8981786d511d',
    browserStackSessionId: sessionId,
    browserStackSessionLink: sessionLink,
    timestamp: new Date().toISOString(),
    result: result.passed ? 'PASS' : 'FAIL',
    durationMs: result.duration || 0,
    retryAttempts: result.retries?.attempts || 0,
    screenshot: screenshotName,
    video: sessionLink,
    error: result.error?.message || '',
    reproduction: result.passed ? '' : `Run test ${testId} on ${deviceName} iOS ${osVersion}.`,
  };
  await fs.writeFile(path.join(evidenceDirectory, 'result.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}

export async function markBrowserStackSession(testTitle: string, passed: boolean, reason: string): Promise<void> {
  const payload = {
    action: 'setSessionStatus',
    arguments: {
      status: passed ? 'passed' : 'failed',
      reason: reason.slice(0, 250),
    },
  };
  await browser.execute(`browserstack_executor: ${JSON.stringify(payload)}`).catch(() => undefined);

  const namePayload = {
    action: 'setSessionName',
    arguments: { name: testTitle.slice(0, 250) },
  };
  await browser.execute(`browserstack_executor: ${JSON.stringify(namePayload)}`).catch(() => undefined);
}
