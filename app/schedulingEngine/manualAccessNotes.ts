export const SCHEDULING_MANUAL_ACCESS_NOTES = {
  currentStatus: "hidden_not_wired",
  featureFlag: "schedulingEngineV1",
  routeName: "SchedulingProfileReview",
  screenFile: "app/SchedulingProfileReviewScreen.tsx",
  previewScreenFile: "app/SchedulingProfileReviewPreviewScreen.tsx",
  dataMode: "local_sample_data_only",
  firebaseMode: "not_connected",
  writeMode: "disabled",
  navigationMode: "not_wired",
  safeToShipAsHiddenCode: true,
  nextActivationSteps: [
    "Keep schedulingEngineV1 false by default.",
    "Wire route only behind Owner/Admin/ScheduleOwner gate.",
    "Start with preview/read-only mode only.",
    "Do not connect Firebase writes until profile review screen is approved.",
    "Use schedulingV1_profiles only for scheduling-specific data.",
  ],
  blockedUntilApproved: [
    "Firebase read integration",
    "Firebase write integration",
    "Auto scheduling",
    "Publishing schedule assignments",
    "Changing existing roster/sync behavior",
  ],
} as const;

export function getSchedulingManualAccessSummary(): string {
  return [
    `Status: ${SCHEDULING_MANUAL_ACCESS_NOTES.currentStatus}`,
    `Feature flag: ${SCHEDULING_MANUAL_ACCESS_NOTES.featureFlag}`,
    `Route: ${SCHEDULING_MANUAL_ACCESS_NOTES.routeName}`,
    `Screen: ${SCHEDULING_MANUAL_ACCESS_NOTES.screenFile}`,
    `Preview: ${SCHEDULING_MANUAL_ACCESS_NOTES.previewScreenFile}`,
    `Data: ${SCHEDULING_MANUAL_ACCESS_NOTES.dataMode}`,
    `Firebase: ${SCHEDULING_MANUAL_ACCESS_NOTES.firebaseMode}`,
    `Writes: ${SCHEDULING_MANUAL_ACCESS_NOTES.writeMode}`,
    `Navigation: ${SCHEDULING_MANUAL_ACCESS_NOTES.navigationMode}`,
  ].join("\n");
}
