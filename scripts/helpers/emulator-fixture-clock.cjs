'use strict';
// Test fixture utility ONLY. Do not import into application or Functions code.
// An immediate Node millisecond clock can precede an Emulator commit carrying
// nanoseconds. Align positive fixtures to their committed server metadata;
// production future-date rejection and all negative fixtures remain unchanged.
function clockAfterCommittedFixture(snapshot, wallClock = Date.now()) {
  if (!/^demo-/.test(process.env.GCLOUD_PROJECT || '')
    || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
    throw new Error('Disposable local Emulator fixture clock only');
  }
  const stamps = [snapshot?.createTime, snapshot?.data()?.createdAt];
  if (!Number.isSafeInteger(wallClock) || stamps.some(s => !s
    || !Number.isSafeInteger(s.seconds) || !Number.isInteger(s.nanoseconds)
    || s.nanoseconds < 0 || s.nanoseconds >= 1e9)) throw new Error('Committed timestamp fixture required');
  const aligned = Math.max(wallClock, ...stamps.map(s => s.seconds * 1000 + Math.ceil(s.nanoseconds / 1e6))) + 1;
  if (aligned - wallClock > 5000) throw new Error('Fixture clock skew exceeds local test tolerance');
  return aligned;
}
module.exports = {clockAfterCommittedFixture};
