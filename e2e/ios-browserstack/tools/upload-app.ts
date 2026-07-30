import fs from 'node:fs';
import { requiredEnvironment } from '../support/environment.js';

const ipaPath = process.argv[2];
if (!ipaPath || !fs.existsSync(ipaPath)) {
  throw new Error('Usage: npm run upload -- <absolute-ipa-path>');
}

const username = requiredEnvironment('BROWSERSTACK_USERNAME');
const accessKey = requiredEnvironment('BROWSERSTACK_ACCESS_KEY');
const form = new FormData();
form.set('file', new Blob([fs.readFileSync(ipaPath)]), 'DutySync.ipa');
form.set('data', JSON.stringify({ custom_id: 'DutySync-iOS-Audit' }));

const response = await fetch('https://api-cloud.browserstack.com/app-automate/upload', {
  method: 'POST',
  headers: {
    Authorization: `Basic ${Buffer.from(`${username}:${accessKey}`).toString('base64')}`,
  },
  body: form,
});
const body = await response.json() as Record<string, unknown>;
if (!response.ok) {
  throw new Error(`BrowserStack upload failed with HTTP ${response.status}.`);
}

console.log(JSON.stringify({
  uploadedAt: new Date().toISOString(),
  appUrl: body.app_url,
  customId: body.custom_id,
}, null, 2));
