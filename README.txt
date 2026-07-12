DutySync Employee Identity Expanded Preflight

PowerShell from C:\projects\DutySync:

Expand-Archive -Path "$env:USERPROFILE\Downloads\DutySync-employee-identity-expanded-preflight.zip" -DestinationPath "C:\projects\DutySync" -Force

node scripts\employee-identity-expanded-preflight.js `
  --confirm-read-only `
  --credentials .\serviceAccountKey.json `
  --project staff-request-app

This script is read-only and performs no Firestore writes.
