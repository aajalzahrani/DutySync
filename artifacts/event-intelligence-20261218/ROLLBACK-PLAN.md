# B138 OTA rollback reference

- Project: `7fec363c-a8f6-43da-981b-4e9499e5cb4e`.
- Channel and branch: `premium-store-candidate`.
- Previous verified B138 group: `f71a0463-5aee-43e8-97bb-b1f48ddd3050`.
- Android update: `01a288a1-30a1-756b-9cfa-64cc2be2754f`.
- iOS update: `01a288a1-30a1-7f4b-8db2-a631cdc5fbc4`.
- Runtime: `1.28.88`; source commit: `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`.

If a verified defect is attributable to the new OTA, first confirm the active group and affected platform. Then republish the pinned previous group to the same branch with `eas update:republish --group f71a0463-5aee-43e8-97bb-b1f48ddd3050 --destination-branch premium-store-candidate --platform all --non-interactive`. Verify both platform update IDs and channel mapping afterward. Do not roll back for an unconfirmed or unrelated issue.
