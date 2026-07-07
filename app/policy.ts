export const POLICY_VERSION = '2026-05-20';

export const PRIVACY_POLICY_TEXT =
  'DutySync is an internal workforce coordination application. The app may store and process employee ID, name, email, shift data, request records, and booking confirmations. This information is used only to operate staff scheduling visibility, vacation and days off requests, shift swaps, booking confirmations, dashboards, and reports. DutySync does not sell personal data and does not use employee data for advertising. Data accuracy depends on authorized employee list and schedule uploads by permitted users. Users should report incorrect or outdated data to RCA Operation for correction.';

export const USER_POLICY_TEXT =
  'DutySync is responsible for keeping login credentials confidential. Employees may view their own schedule and submit requests accurately. Unauthorized access, editing, exporting, deletion, disclosure, copying, forwarding, or misuse of employee data, schedules, requests, bookings, reports, directory information, or notification content is not allowed. Users must not make changes on behalf of another person unless their role explicitly authorizes it. Continued use of DutySync means the user accepts this policy and any updated policy shown in the app.';

export function hasAcceptedCurrentPolicy(user: any) {
  return (
    String(user?.policyAcceptedVersion || '') === POLICY_VERSION &&
    String(user?.privacyAcceptedVersion || '') === POLICY_VERSION
  );
}
