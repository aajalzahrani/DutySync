# Event Intelligence Center 2.0 — final local qualification

The candidate is based on the exact active B138 source, commit `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`, OTA group `f71a0463-5aee-43e8-97bb-b1f48ddd3050`, runtime `1.28.88`. The active source and channel receipt are in `active-b138-source-provenance.json`. No production revision, OTA channel, measurement schedule, Firestore rule, backend function, or staged service was changed in this pass.

## Completed

- Requalified the eight additional integration suites against current operational contracts: all eight pass. In particular, the Line Manager bulk test now asserts the active server denial and zero writes, preserving Owner/Operation authority.
- Requalified the nine Events suites: all nine pass. Source tests and transaction budget tests remain synthetic, not evidence of production reads.
- Verified the Events page and detail views on the Android emulator in light and dark themes. The final captures are `emulator-events-light.png`, `emulator-event-detail-light.png`, `emulator-events-dark-after-fix.png`, and `emulator-event-detail-dark-final.png`. A dark theme contrast defect in the shift date label and a search input background defect were corrected locally. Authenticated roles, physical Android, iOS native interaction, and real push interactions remain unverified.
- NotificationProvider is byte identical to the active B138 commit. Its published history pager, push and foreground polling architecture differs semantically from the older routing pin; the provider was preserved. Routing, identity, device session, history paging, target denial, and notification contract tests pass. Three tested legacy notification suites still fail against the active architecture or older expectations; details are in `notification-gates-results.json`. No optimization or savings are claimed for Notifications.
- The 13 protected query fingerprints differ from the older manifest, but every candidate file is byte identical or line ending equivalent to the active B138 source. No query behavior was changed by this candidate. See `query-surface-attribution.json`.

## Release decision

**HOLD — no OTA or backend deployment.** `release:verify` passes preflight, pipeline, typecheck, biometric checks and OTA checks 1–24, then fails the NotificationProvider hash pin (`E0EF1FAA...` expected; active B138 and candidate `DBBFED1C...`). The Firebase offline gate fails 53 protected file hashes and the 13 query fingerprints. The original protection manifests were preserved; a reviewed local candidate manifest records the exact candidate files but is not a replacement release authority. The mandatory physical device and push interaction checks are also unavailable. The Scheduling smoke fails an unchanged, preexisting focused projection assertion; it is recorded separately in `scheduling-final.log`.

The two executive release suites pass independently (29 and 32 assertions). `firebase:release-gate:smoke` also remains blocked by its historical B137 source pin for `app/EventsScreen.tsx`; its exact failure is in `firebase-gate-smoke-final.log`.

The source of the hash divergence is documented in `protected-gate-attribution.json` and the active source receipt. The safe next release step requires an authorized migration of the protected baselines from the proven active source, plus device dependent qualification. Replacing the historical pins inside the existing gates or publishing with a failed gate would violate the release policy.

Final logs: `release-verify-final.log`, `firebase-offline-final.log`, `additional-gates-final-results.json`, `final-nine-rerun-results.json`, and the platform export logs. Exported bundles are local candidates only. Production savings and post-release read windows are not activated because no release occurred. Existing scheduled measurements were not changed.
