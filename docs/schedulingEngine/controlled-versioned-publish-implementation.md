# Controlled Versioned Publish Implementation

Status: dry-run adapter added.

The adapter validates the planned write order and owner confirmation but does not write live data.

It always returns:
- `dryRun: true`
- `published: false`
- `activePointerUpdated: false`

Live Firestore publish is blocked until Firebase publish paths and active pointer behavior are explicitly confirmed.
