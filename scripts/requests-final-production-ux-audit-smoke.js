'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const files = {
  requests: 'app/RequestsScreen.tsx',
  create: 'app/NewRequestScreen.tsx',
  details: 'app/RequestDetailsScreen.tsx',
  swap: 'app/SwapRequestScreen.tsx',
  inbox: 'app/SwapInboxScreen.tsx',
  approvals: 'app/SwapApprovalsScreen.tsx',
  rejection: 'app/SwapRejectionReasonPanel.tsx',
  settings: 'app/RequestSettingsScreen.tsx',
  ui: 'app/DutySyncUI.tsx',
  tokens: 'app/requests/requestExperienceTokens.ts',
};

const source = Object.fromEntries(Object.entries(files).map(([key, rel]) => [key, fs.readFileSync(path.join(root, rel), 'utf8')]));
let checks = 0;
function check(value, label) { assert.ok(value, label); checks += 1; }
function has(key, text, label) { check(source[key].includes(text), label); }
function lacks(key, text, label) { check(!source[key].includes(text), label); }
function match(key, regex, label) { check(regex.test(source[key]), label); }

function hexToLuminance(hex) {
  const value = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const l1 = hexToLuminance(a);
  const l2 = hexToLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// Final Request-only visual tokens: readable on all light DutySync request surfaces.
has('tokens', "mutedText: '#5F6B7C'", 'Request muted text token is locked');
has('tokens', "coralText: '#B9443A'", 'Readable coral text token is locked');
has('tokens', "sageText: '#2B7655'", 'Readable sage text token is locked');
has('tokens', "redText: '#B9443A'", 'Readable red text token is locked');
has('tokens', "amberText: '#8F5A00'", 'Readable amber text token is locked');
for (const [name, fg] of Object.entries({ muted: '#5F6B7C', coral: '#B9443A', sage: '#2B7655', red: '#B9443A', amber: '#8F5A00' })) {
  for (const bg of ['#FFF9F2', '#FFFFFF', '#FFF4E8']) {
    check(contrast(fg, bg) >= 4.5, `${name} Request text meets 4.5:1 contrast on ${bg}`);
  }
}

// Every Requests surface uses the Request-only readability layer.
for (const key of ['requests', 'create', 'details', 'swap', 'inbox', 'approvals', 'settings']) {
  has(key, "./requests/requestExperienceTokens", `${files[key]} imports Request UX tokens`);
  lacks(key, 'color: colors.mutedText', `${files[key]} does not use low-contrast mutedText for styled copy`);
  lacks(key, 'color: colors.coral,', `${files[key]} does not use low-contrast coral for styled light-surface copy`);
  lacks(key, 'color: colors.sage,', `${files[key]} does not use low-contrast sage for styled light-surface copy`);
  lacks(key, 'color: colors.red,', `${files[key]} does not use low-contrast red for styled light-surface copy`);
}

// Main workspace: hierarchy, reading size, copy, controls.
has('requests', 'Choose a Request', 'Main workspace heading uses polished English');
has('requests', 'Search employee name or ID', 'Search placeholder uses sentence case');
has('requests', 'Sent & received shift swaps', 'Swap Inbox description matches actual scope');
has('requests', 'Vacation, Days Off & Shift Swap', 'Requests hero uses the approved product names');
has('requests', 'segmentedTab: { flex: 1, minHeight: 44', 'Main segmented tabs meet 44pt target');
has('requests', 'segmentedTabText: { color: requestExperienceColors.mutedText, fontSize: 13.5', 'Main tabs are comfortably readable');
has('requests', 'sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5', 'Main section labels are readable and high contrast');
has('requests', 'cardSub: { color: requestExperienceColors.mutedText, fontSize: 13, lineHeight: 18', 'Request card metadata is readable');
has('requests', 'compactFactLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5', 'Request facts are readable');
has('requests', 'exchangeDate: { color: requestExperienceColors.mutedText, fontSize: 12.5', 'Embedded swap dates are readable');
has('requests', 'detailsButtonText: { color: colors.navy, fontSize: 13.5', 'Details action is readable');
has('requests', 'hitSlop={REQUEST_TOUCH_HIT_SLOP}', 'Compact main actions receive enlarged touch targets');
has('requests', 'accessibilityState={{ selected: requestView ===', 'Main tabs expose selected state');
has('requests', '<StatusBadge status={item.status} highContrast />', 'Request status badges use high-contrast mode');

// Vacation / Days Off creation.
has('create', 'dateTileLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5', 'Date labels are readable');
has('create', 'was submitted for Operation review.', 'Request submission confirmation is concise and customer-facing');
has('create', 'factValue: { color: colors.text, fontSize: 13', 'Creation facts are readable');
has('create', 'operationalSelected: { color: requestExperienceColors.mutedText, fontSize: 12.5', 'Selected Vacation range comparison is readable');
has('create', 'optionalText: { marginLeft: \'auto\', color: requestExperienceColors.mutedText, fontSize: 12.5', 'Optional note label is readable');
has('create', 'reviewFactLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5', 'Review labels are readable');
has('create', "import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';", 'Vacation and Days Off use the shared DutySync range calendar');
has('create', '<DutySyncDateRangeCalendar', 'Request date ranges use one polished cross-platform calendar');
lacks('create', './components/SemanticDateTimePicker', 'Request date ranges no longer use the native semantic date picker');
lacks('create', '<DateTimePicker', 'Request creation does not mount native date picker views');
has('create', 'hitSlop={REQUEST_TOUCH_HIT_SLOP}', 'Creation compact controls have enlarged touch areas');

// Details.
has('details', 'heroDateMonth: { color: \'rgba(255,255,255,0.84)\', fontSize: 12.5', 'Hero month text is readable');
has('details', 'metricLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5', 'Details metrics are readable');
has('details', 'timelineSub: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18', 'Timeline metadata is readable');
has('details', 'width: 44,\n    height: 44', 'Details back target is 44pt');
has('details', 'hitSlop={REQUEST_TOUCH_HIT_SLOP}', 'Details back target has touch padding');

// Smart / Manual Swap.
has('swap', 'Choose your swap flow', 'Smart Shifter explains Single and Linked format in customer language');
has('swap', 'label="Single"', 'Single Smart Swap remains a first-class format');
has('swap', 'label="Linked"', 'Linked Smart Swap is available inside Smart Shifter');
has('swap', '2 matches · 1 request', 'Linked format communicates the bundled request clearly');
has('swap', "label: 'Checking eligibility'", 'Smart Check starts with eligibility feedback');
has('swap', "label: 'Reviewing schedules'", 'Smart Check communicates schedule review');
has('swap', "label: 'Checking work & rest'", 'Smart Check communicates work and rest review');
has('swap', "label: 'Reviewing coverage'", 'Smart Check communicates coverage review');
has('swap', 'Check 3 Employees & Send', 'Linked submit action is explicit without technical language');
has('swap', 'Check & Send', 'Single Smart submit action uses the shared premium journey');
has('swap', 'Ready and sent', 'Smart success state is customer-facing and concise');
has('swap', 'Both employees received the part that belongs to them.', 'Linked success confirms private per-employee delivery');
has('swap', 'Track Request', 'Smart success provides a clear next action');
has('swap', 'modeTab: { flex: 1, minHeight: 44', 'Smart/Manual mode tabs meet 44pt');
has('swap', 'shapeButton: { flex: 1, minHeight: 64', 'Single/Linked format cards provide generous touch targets');
has('swap', 'modeText: { color: requestExperienceColors.mutedText, fontSize: 13.5', 'Mode labels are readable');
has('swap', 'smartMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5', 'Smart candidate metadata is readable');
has('swap', 'smartShiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5', 'Smart candidate dates are readable');
has('swap', 'accessibilityState={{ selected: active }}', 'Smart/Manual tabs expose selected state');
has('swap', 'smartShiftType', 'Same-shift Smart Shifter guard remains present');
lacks('swap', 'checkPersonnelFileRequestAllowed', 'Smart submit does not duplicate Personnel File validation on the client');
lacks('swap', 'personnelFileService', 'Smart submit keeps authoritative Personnel validation on the server');

// Swap Inbox.
has('inbox', 'Single and Linked Smart Swaps in one place', 'Inbox hero copy describes the unified Smart experience');
has('inbox', 'Accept My Part', 'Linked receiver action is scoped to the employee part');
has('inbox', 'Accept Swap', 'Single receiver action remains clear');
has('inbox', 'Smart Check in progress', 'Acceptance uses a premium Smart Check state instead of a technical spinner');
has('inbox', 'DECLINE REASON', 'Decline flow exposes customer-facing reason choices inline');
has('inbox', 'Not available', 'Decline choices include availability without technical codes');
has('inbox', 'Schedule conflict', 'Decline choices include schedule conflict without technical codes');
has('inbox', 'Personal commitment', 'Decline choices include a private personal option');
has('inbox', 'Your shift details are shown here. The other response stays private.', 'Linked receiver experience protects the other employee response');
has('inbox', 'item.requestCode', 'Inbox surfaces the human-friendly request code');
has('inbox', 'tab: { flex: 1, minHeight: 44', 'Inbox tabs meet 44pt');
has('inbox', 'tabText: { color: requestExperienceColors.mutedText, fontSize: 13', 'Inbox tab labels are readable');
has('inbox', 'cardTime: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16', 'Inbox card timestamps are readable');
has('inbox', 'timelineMeta: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 16', 'Inbox journey timestamps are readable');
has('inbox', '<StatusBadge status={displayStatus(item, receiver)} highContrast />', 'Inbox statuses use high-contrast mode');
has('inbox', 'accessibilityState={{ selected: active }}', 'Inbox tabs expose selected state');

// Swap Approvals.
has('approvals', 'Smart Shifter Only', 'Auto Approval rule uses product language');
has('approvals', 'Eligible Smart Shifter swaps will be approved automatically until 1 hour before the earliest shift.', 'Auto Approval confirmation uses the Smart Shifter product name');
has('approvals', 'Approve Shift Swap?', 'Approval confirmation clearly names the action');
has('approvals', 'SwapRejectionReasonPanel', 'Rejection uses the shared premium reason experience');
has('rejection', 'Reject Request', 'Rejection confirmation clearly names the action');
has('rejection', 'SUGGESTED', 'Rejection flow highlights the suggested reason visually');
has('approvals', '1-Hour Cutoff', 'Auto Approval one-hour cutoff is written clearly');
has('approvals', 'Different Dates', 'Same-date guard is written in customer language');
has('approvals', 'No Pending Swap Approvals', 'Empty-state capitalization is consistent');
has('approvals', 'Recent Swap History', 'History heading is consistently titled');
lacks('approvals', 'Dashboard Sync:', 'Internal dashboard sync state is not exposed');
has('approvals', 'cardSub: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17', 'Approval card metadata is readable');
has('approvals', 'timelineMeta: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 16', 'Approval journey timestamps are readable');
has('approvals', 'historyMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17', 'History metadata is readable');
has('approvals', 'requestExperienceColors.coralText', 'Approval accent text uses readable coral');
has('approvals', 'requestExperienceColors.sageText', 'Approval accent text uses readable sage');

// Request Settings.
has('settings', 'Choose a Period', 'Settings heading uses polished English');
has('settings', 'yearChip: { flex: 1, minHeight: 44', 'Year controls meet 44pt');
has('settings', 'manualSwitch: { minWidth: 88, minHeight: 44', 'Manual Close control meets 44pt');
has('settings', 'dateBtn: { minHeight: 44', 'Close Date control meets 44pt');
has('settings', 'yearChipText: { color: requestExperienceColors.mutedText, fontSize: 14', 'Year controls are readable');
has('settings', 'controlHint: { color: requestExperienceColors.mutedText, fontSize: 13', 'Settings hints are readable');
has('settings', 'outcomeDetail: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18', 'Effective policy details are readable');
has('settings', 'accessibilityLabel="Decrease maximum days"', 'Days Off decrement control has an accessible name');
has('settings', 'accessibilityLabel="Increase maximum days"', 'Days Off increment control has an accessible name');
has('settings', 'accessibilityState={{ selected: yearNumber === y }}', 'Year selection exposes accessibility state');
has('settings', 'accessibilityState={{ selected: selectedPeriod === p.period }}', 'Period selection exposes accessibility state');

// Status component is opt-in so non-Requests surfaces are unchanged.
has('ui', 'highContrast = false', 'Shared StatusBadge keeps default behavior outside Requests');
has('ui', "amber: '#8F5A00'", 'High-contrast pending status text is defined');
has('ui', "sage: '#2B7655'", 'High-contrast approved status text is defined');
has('ui', "red: '#B9443A'", 'High-contrast rejected status text is defined');

// Customer-facing internal-name leakage check.
const requestSources = ['requests', 'create', 'details', 'swap', 'inbox', 'approvals', 'settings'].map((key) => source[key]).join('\n');
for (const rawVisible of [
  'pending_supervisor',
  'pending_operation',
  'requestType',
  'autoApprovalEnabled',
  'smartSwapsOnly',
  'minimumLeadHours',
  'closeAtShiftStart',
]) {
  check(
    !requestSources.includes(`>${rawVisible}<`) &&
      !requestSources.includes(`>"${rawVisible}"<`) &&
      !requestSources.includes(`>'${rawVisible}'<`),
    `Raw internal label is not rendered as visible text: ${rawVisible}`,
  );
}
for (const banned of ['Choose A Request', 'Choose A Period', 'Select A Match', 'Search Employee Name Or ID', 'Dashboard Sync:', 'Not Recorded', 'Vacation, days off & shift exchange', 'Shift Swap Inbox', 'Accept swap?', 'Reject swap?', 'Eligible Smart Swaps']) {
  check(!requestSources.includes(banned), `Legacy or technical copy is absent: ${banned}`);
}

console.log(`PASS: Requests final production UX audit smoke (${checks} assertions).`);
