# Staff and Orientee Directory

## Collections

- `employees/{employeeIdNormalized}`
  - App-owned fields such as role, permissions, auth uid, push token, settings, and created metadata are preserved.
  - Staff Data sync writes only:
    - `employeeId`
    - `staffActive`
    - `staffProfile`
    - `staffSearchTokens`
    - `staffDataHash`
    - `staffDataSyncedAt`
- `orienteeDirectory/{orienteeId}`
  - Stores Orientee Data profile, activity status, search tokens, and source hash.
- `employees/{orienteeId}`
  - Created/updated only as a lightweight access/profile document for orientees.
  - Existing protected roles are not downgraded to `orientee`.
- `settings/staffDataDirectory`
  - Last Staff Data sync status.
- `settings/orienteeDataDirectory`
  - Last Orientee Data sync status.

## Reads

- Staff Directory and Orientee Directory do not load all records on screen open.
- Search performs:
  - one exact ID lookup when an ID-like search is entered
  - one limited `array-contains` query against search tokens
- No realtime listeners are used for directory search.

## Writes

- Manual Upload and OneDrive sync route `Staff Data.xlsx` and `Orientee Data.xlsx` to their directory importers.
- Sync uses per-type file hash and a 2-hour automatic cooldown.
- If the file hash is unchanged, bulk writes are skipped.
- Individual records are written only when the record hash changed.

## Release Decision

- App UI changes are JavaScript/TypeScript only.
- Function importer changes require Firebase Functions deploy.
- No native dependency or build setting was added for this feature.
- Expected release path: Expo Update for app UI plus Firebase Functions deploy for importer support.
