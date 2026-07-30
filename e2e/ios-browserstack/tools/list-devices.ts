import fs from 'node:fs/promises';
import path from 'node:path';
import { requiredEnvironment } from '../support/environment.js';

const username = requiredEnvironment('BROWSERSTACK_USERNAME');
const accessKey = requiredEnvironment('BROWSERSTACK_ACCESS_KEY');
const response = await fetch('https://api-cloud.browserstack.com/app-automate/devices.json', {
  headers: {
    Authorization: `Basic ${Buffer.from(`${username}:${accessKey}`).toString('base64')}`,
  },
});
if (!response.ok) {
  throw new Error(`BrowserStack device query failed with HTTP ${response.status}.`);
}
const devices = await response.json() as Array<Record<string, unknown>>;
const ios = devices
  .filter((device) => device.os === 'ios' && device.realMobile === true)
  .map(({ device, os_version, device_tier, device_limit }) => ({
    device,
    osVersion: os_version,
    deviceTier: device_tier,
    deviceLimit: device_limit,
  }));
const output = path.resolve('reports', 'available-ios-devices.json');
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, `${JSON.stringify(ios, null, 2)}\n`, 'utf8');
console.log(`Recorded ${ios.length} available real iOS configurations in ${output}.`);
