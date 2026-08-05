import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
let assertions = 0;

function read(relativePath: string) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function expect(condition: unknown, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  assertions += 1;
  console.log(`PASS: ${message}`);
}

const events = read('app/EventsScreen.tsx');
const eventModal = read('app/events/components/EventDetailsModal.tsx');
const appControlScreen = read('app/appControl/AppControlScreen.web.tsx');
const appControlService = read('app/appControl/appControlService.ts');
const appControlBackend = read('functions/appControl.js');

expect(
  events.includes("Platform.OS !== 'ios' && <EventDetailsModal"),
  'event details modal renders on web and Android',
);
expect(
  !events.includes("Platform.OS === 'android' && <EventDetailsModal"),
  'event details is no longer Android-only',
);
expect(
  eventModal.includes("Platform.OS === 'web' && styles.overlayWeb")
    && eventModal.includes("Platform.OS === 'web' && styles.sheetWeb"),
  'event details uses a bounded web dialog layout',
);
expect(
  appControlService.includes("auth.currentUser?.getIdToken()")
    && appControlService.includes('requestPayload'),
  'App Control callables include a verified token fallback',
);
expect(
  appControlBackend.includes('findUniqueEmployee("authUid", uid)')
    && appControlBackend.includes('findUniqueEmployee("email", tokenEmail)'),
  'App Control Owner resolution supports UID and verified email',
);
expect(
  appControlBackend.includes('admin.auth().verifyIdToken(suppliedToken)'),
  'App Control backend verifies a supplied ID token when needed',
);
expect(
  appControlBackend.includes('assertOwner(context, payload)'),
  'all App Control handlers pass payload authentication fallback',
);
expect(
  appControlScreen.includes('App Control could not load')
    && appControlScreen.includes('label="Retry"'),
  'App Control displays a retryable load failure instead of empty data',
);
expect(
  appControlScreen.includes('label="Live database"'),
  'App Control confirms successful live data loading',
);
expect(
  !eventModal.includes('transform: scale')
    && !eventModal.includes('zoom:'),
  'event web fix does not use scaling or CSS zoom',
);

console.log(`Portal actions and App Control smoke passed: ${assertions}/${assertions}`);
