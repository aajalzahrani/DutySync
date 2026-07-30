# DutySync iOS BrowserStack Acceptance

This isolated WebdriverIO/Appium XCUITest project runs DutySync acceptance checks on BrowserStack real iPhones.

## Required Environment

- `BROWSERSTACK_USERNAME`
- `BROWSERSTACK_ACCESS_KEY`
- `BROWSERSTACK_APP_URL` returned by the upload command

Credentials are read from environment variables only. They must not be added to files or command output.
The upload remains labeled with the stable custom ID `DutySync-iOS-Audit`, but test sessions use the exact returned `bs://...` app URL.

## Commands

```powershell
npm install
npm run upload -- "C:\absolute\path\DutySync.ipa"
$env:BROWSERSTACK_APP_URL = "<app URL returned by upload>"
npm run test:wave0
npm run test:events-live
npm run summarize
```

Wave 0 uses synthetic Demo mode. It does not submit production forms or access production employee data.

The separate Events live suite signs in to the actual app with a dedicated non-personal test account,
opens real Event records, and exercises filters plus the New Event and decision-confirmation buttons.
It deliberately backs out before Submit/Confirm, so it does not change production data.

Additional environment variables for the live Events suite:

- `DUTYSYNC_TEST_EMAIL`
- `DUTYSYNC_TEST_PASSWORD`

The test account must have Events access and at least one actionable Event in the previous/current/next
30-day ranges.

Reports are written to `reports/`. Evidence is written to `docs/audits/ios/evidence/browserstack/`.

Cloud re-signing and automation limitations are recorded as blocked results. They are never converted to passing results.
