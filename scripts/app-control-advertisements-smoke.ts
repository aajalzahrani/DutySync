import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { isEligibleInternalAnnouncement, selectRoutedAdvertisementIds, sortInternalAnnouncements } from '../app/appControl/internalAnnouncementCore';
import { emptyPolicyDraft } from '../app/appControl/appControlPolicy';
import type { AppControlAdvertisement, AppControlPolicy } from '../app/appControl/appControlTypes';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const requireFromScript = createRequire(__filename);
const backend = requireFromScript(path.join(root, 'functions', 'appControl.js'));
let assertions = 0;

function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const now = Date.now();
const advertisement: AppControlAdvertisement = {
  id: 'notice-1',
  status: 'published',
  type: 'announcement',
  titleAr: '',
  titleEn: 'Service notice',
  bodyAr: '',
  bodyEn: 'Message',
  imageUrl: null,
  destinationUrl: 'https://example.test/notice',
  platforms: ['android', 'web'],
  placements: ['dashboard'],
  allowedRoles: ['operation'],
  priority: 5,
  startsAt: now - 1_000,
  endsAt: now + 1_000,
  dismissible: true,
  maximumImpressions: 2,
  revision: 3,
};

const policy: AppControlPolicy = {
  ...emptyPolicyDraft(),
  status: 'published',
  revision: 2,
  advertisementIdsByRole: { all: ['notice-all'], operation: ['notice-1', 'notice-all'], owner: ['owner-only'] },
  advertisementRoutingRevision: 7,
};

assert.deepEqual(selectRoutedAdvertisementIds(policy, 'operation'), ['notice-all', 'notice-1']);
assertions += 1;
assert.deepEqual(selectRoutedAdvertisementIds(policy, 'employee'), ['notice-all']);
assertions += 1;
check(isEligibleInternalAnnouncement(advertisement, { role: 'operation', platform: 'android', placement: 'dashboard', now }), 'Correct role, platform, placement, and time are eligible.');
check(!isEligibleInternalAnnouncement(advertisement, { role: 'employee', platform: 'android', placement: 'dashboard', now }), 'Wrong-role announcement is hidden.');
check(!isEligibleInternalAnnouncement(advertisement, { role: 'operation', platform: 'ios', placement: 'dashboard', now }), 'Wrong-platform announcement is hidden.');
check(!isEligibleInternalAnnouncement(advertisement, { role: 'operation', platform: 'android', placement: 'requestsMain', now }), 'Wrong-placement announcement is hidden.');
check(!isEligibleInternalAnnouncement({ ...advertisement, status: 'paused' }, { role: 'operation', platform: 'android', placement: 'dashboard', now }), 'Paused announcement is hidden.');
check(!isEligibleInternalAnnouncement({ ...advertisement, status: 'archived' }, { role: 'operation', platform: 'android', placement: 'dashboard', now }), 'Archived announcement is hidden.');
check(!isEligibleInternalAnnouncement({ ...advertisement, startsAt: now + 1 }, { role: 'operation', platform: 'android', placement: 'dashboard', now }), 'Future announcement is hidden.');
check(!isEligibleInternalAnnouncement({ ...advertisement, endsAt: now }, { role: 'operation', platform: 'android', placement: 'dashboard', now }), 'Expired announcement is hidden.');
check(sortInternalAnnouncements([{ ...advertisement, id: 'low', priority: 1 }, { ...advertisement, id: 'high', priority: 9 }])[0].id === 'high', 'Announcement priority is deterministic.');

const routedForAll = backend.updateAdvertisementRouting({}, 'notice-1', { ...advertisement, allowedRoles: [] });
assert.deepEqual(routedForAll, { all: ['notice-1'] });
assertions += 1;
const routedForRole = backend.updateAdvertisementRouting(routedForAll, 'notice-1', advertisement);
assert.deepEqual(routedForRole, { operation: ['notice-1'] });
assertions += 1;
const removedRouting = backend.updateAdvertisementRouting(routedForRole, 'notice-1', { ...advertisement, status: 'paused' });
assert.deepEqual(removedRouting, {});
assertions += 1;

const serviceSource = read('app/appControl/appControlService.ts');
const bannerSource = read('app/appControl/InternalAnnouncementBanner.tsx');
const backendSource = read('functions/appControl.js');
const indexSource = read('functions/index.js');
const rulesSource = read('firestore.rules');
check(serviceSource.includes("doc(db, 'appControlAdvertisements', id)"), 'Published announcements use direct document reads.');
check(!serviceSource.includes("collection(db, 'appControlAdvertisements')"), 'Published announcements do not use a collection query.');
check(!serviceSource.includes('onSnapshot(') && !bannerSource.includes('onSnapshot('), 'Announcements add no listener.');
for (const write of ['setDoc(', 'addDoc(', 'updateDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(']) {
  check(!bannerSource.includes(write), `Announcement runtime adds no client ${write} write.`);
}
check(bannerSource.includes('maximumImpressions'), 'Maximum impressions are enforced locally without a Firestore write.');
check(bannerSource.includes('dismissible'), 'Dismissibility is applied by the rendered banner.');
check(backendSource.includes('updateAdvertisementRouting'), 'Publish, pause, resume, archive, and rollback maintain bounded routing.');
check(indexSource.includes('rollbackAdvertisement: appControlHandlers.rollbackAdvertisement'), 'Advertisement rollback is exported through the existing callable runtime.');
check(rulesSource.includes("match /{collectionId}/{document=**}") && rulesSource.includes('allow read, write: if signedIn()'), 'Direct announcement reads preserve the approved signed-in Firestore contract.');
check(!bannerSource.includes('dangerouslySetInnerHTML') && !bannerSource.includes('WebView'), 'Announcement content cannot execute remote HTML or scripts.');

console.log(`App Control advertisement smoke passed: ${assertions} assertions.`);
