import path from 'node:path';
import { IOS_DEVICE_MATRIX } from './config/devices.js';
import { captureTestEvidence, markBrowserStackSession } from './support/evidence.js';
import { browserStackAppUrl, requiredEnvironment } from './support/environment.js';

const projectRoot = path.resolve(import.meta.dirname, '..', '..');
process.env.DUTYSYNC_PROJECT_ROOT = projectRoot;
const buildName = `DutySync iOS Audit 1.28.84 (134) ${new Date().toISOString()}`;
const requestedDeviceIds = new Set(
  (process.env.BROWSERSTACK_DEVICE_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
);
const selectedDevices = requestedDeviceIds.size > 0
  ? IOS_DEVICE_MATRIX.filter((device) => requestedDeviceIds.has(device.id))
  : IOS_DEVICE_MATRIX;

if (selectedDevices.length === 0) {
  throw new Error('BROWSERSTACK_DEVICE_IDS did not match a configured iOS device.');
}

export const config: WebdriverIO.Config = {
  runner: 'local',
  user: requiredEnvironment('BROWSERSTACK_USERNAME'),
  key: requiredEnvironment('BROWSERSTACK_ACCESS_KEY'),
  hostname: 'hub-cloud.browserstack.com',
  port: 443,
  protocol: 'https',
  path: '/wd/hub',
  specs: ['./specs/**/*.e2e.ts'],
  suites: {
    wave0: ['./specs/wave0.core.e2e.ts'],
    wave1Events: ['./specs/wave1.events.live.e2e.ts'],
  },
  maxInstances: 1,
  capabilities: selectedDevices.map((device) => ({
    platformName: 'iOS',
    'appium:automationName': 'XCUITest',
    'appium:deviceName': device.deviceName,
    'appium:platformVersion': device.osVersion,
    'appium:app': browserStackAppUrl(),
    'appium:autoAcceptAlerts': false,
    'appium:newCommandTimeout': 300,
    'bstack:options': {
      deviceName: device.deviceName,
      osVersion: device.osVersion,
      realMobile: true,
      projectName: 'DutySync iOS Runtime Acceptance',
      buildName,
      sessionName: `${device.className} - Wave 0`,
      debug: true,
      video: true,
      networkLogs: true,
      deviceLogs: true,
      idleTimeout: 300,
      resignApp: true,
      enableCameraImageInjection: true,
    },
  })),
  logLevel: 'warn',
  bail: 0,
  waitforTimeout: 15_000,
  connectionRetryTimeout: 180_000,
  connectionRetryCount: 1,
  framework: 'mocha',
  reporters: [
    'spec',
    ['junit', {
      outputDir: './reports/junit',
      outputFileFormat: ({ cid }: { cid: string }) => `dutysync-ios-${cid}.xml`,
    }],
  ],
  mochaOpts: {
    ui: 'bdd',
    timeout: 120_000,
    retries: 0,
    grep: process.env.BROWSERSTACK_TEST_GREP || undefined,
  },
  afterTest: async function (test, _context, result) {
    await captureTestEvidence(test.title, result);
    await markBrowserStackSession(
      test.title,
      result.passed,
      result.passed ? 'Evidence-backed automated assertion passed.' : result.error?.message || 'Automated assertion failed.',
    );
  },
};
