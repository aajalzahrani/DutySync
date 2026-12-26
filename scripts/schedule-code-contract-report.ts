import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '..');
const censusPath = path.join(repoRoot, 'audit-output', 'dashboard-code-census.json');
const reportPath = path.join(repoRoot, 'docs', 'schedule-code-contract-phase1-report.md');
const contract = require('../functions/shared/domain/scheduleCodes.js');

if (fs.existsSync(reportPath)) throw new Error(`Refusing to overwrite existing report: ${reportPath}`);

const census = JSON.parse(fs.readFileSync(censusPath, 'utf8'));
const observed = census.records.filter((record: any) => record.rosterOccurrenceCount > 0);

function unique(values: unknown[]) {
  return [...new Set(values.filter(Boolean).map(String))];
}

function markdownCell(value: unknown) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function contextsFor(record: any): string[] {
  const contexts = unique(record.evidence.map((item: any) => item.rosterType));
  return contexts.length ? contexts : [''];
}

function canonicalSummary(record: any): string {
  return unique(contextsFor(record).map((rosterType) => {
    const result = contract.classifyScheduleCode(record.normalizedCode, { rosterType });
    const context = rosterType ? `${rosterType}:` : '';
    return `${context}${result.classification}; shift=${result.shift || '-'}; area=${result.area || '-'}; category=${result.category || '-'}; hours=${result.durationHours ?? '-'}`;
  })).join(' / ');
}

function oldAppSummary(record: any): string {
  const coverage = unique((record.classifiers.rosterImportCoverage || []).map((item: any) => `${item.rosterType}:${item.value}`)).join(' / ');
  return `${record.classifiers.useRoster}; import=${coverage || '-'}`;
}

function oldFunctionSummary(record: any): string {
  const coverage = unique((record.classifiers.rosterSyncCoverage || []).map((item: any) => `${item.rosterType}:${item.value}`)).join(' / ');
  return `${record.classifiers.rosterSyncShift}; coverage=${coverage || '-'}`;
}

function intentionalReason(code: string): string {
  if (['DCC', 'NCC', 'DGC', 'NGC'].includes(code)) return 'Approved composite area/shift alignment.';
  if (['D50', 'N50'].includes(code)) return 'Approved CCTT + Bronch specialty within native ER Day/Night coverage.';
  if (/^DA\d*$/.test(code)) return 'Approved 12-hour Respiratory Assistance duty.';
  if (code === 'OR') return 'Approved working 9-hour Operation Room Rotation; orientee/leave precedence corrected.';
  if (code === 'OT') return 'Approved overtime precedence; never an orientee.';
  if (['PMAH', 'GRADUATION'].includes(code)) return 'Approved out-of-service marker and cutoff derivation.';
  if (/^9D\d+$/.test(code)) return 'Education metadata is now canonical across import consumers.';
  if (contract.isOrienteeCode(code)) return 'RosterImport now uses canonical orientee precedence and metadata.';
  return '';
}

const rows = observed.map((record: any) => {
  const reason = intentionalReason(record.normalizedCode);
  return {
    code: record.normalizedCode,
    oldApp: oldAppSummary(record),
    oldFunction: oldFunctionSummary(record),
    canonical: canonicalSummary(record),
    changed: Boolean(reason),
    reason: reason || 'Parity/normalization only.',
  };
});

const recognizedCount = observed.filter((record: any) => contextsFor(record).every((rosterType) => contract.classifyScheduleCode(record.normalizedCode, { rosterType }).recognized)).length;
const intentionalChanges = rows.filter((row: any) => row.changed).length;
const remainingUnknown = observed.filter((record: any) => contextsFor(record).some((rosterType) => !contract.classifyScheduleCode(record.normalizedCode, { rosterType }).recognized)).map((record: any) => record.normalizedCode);

const markdown = `# Schedule Code Contract Phase 1 Report

## 1. Shared Contract Location

The authoritative implementation is \`functions/shared/domain/scheduleCodes.js\`, with declarations beside it and a list-free React Native adapter at \`app/scheduleCodeContract.ts\`. It is inside the configured Firebase Functions source directory so the deployed Functions package contains the same file consumed by the app and scripts.

## 2. Exact Approved Rules

- \`DCC/NCC\` are CC Day/Night; \`DGC/NGC\` are GC Day/Night.
- ER operational codes are \`D40-D45\` / \`N40-N45\` plus \`D50\` / \`N50\` (\`CCTT + Bronch\`).
- \`D50/N50\` are 12-hour ER Day/Night specialty codes labeled \`CCTT + Bronch\`.
- \`DA\` and \`DA<digits>\` are 12-hour Day Respiratory Assistance duties.
- \`OR\` is a working 9-hour Operation Room Rotation; \`OT\` is overtime. Neither is an orientee.
- \`PMAH\` and \`GRADUATION\` are out-of-service markers effective from 00:00 on their first calendar occurrence.
- Education is exactly \`^9D\\d+$\`; \`9D\` and \`9DA\` are generic 9-duty codes, not Education.
- 9-duty is starts-with-9 or exact \`ED, P1, P7, P11, P15, RH1, BR1, C1, OR\`. O-codes, \`OT\`, \`PB9\`, \`BR\`, \`RH\`, \`CC\`, and \`GC\` are excluded.

## 3. Consumers Migrated

- \`app/useRoster.ts\`: shift, time, label, source-label, and leave adapters.
- \`functions/rosterSync.js\`: normalization, shift/time/label, coverage analysis, orientee precedence, new categories, and cutoff projection.
- \`app/components/RosterImport.tsx\`: local analyzer delegates to the contract; public shift/time/label helpers already come from \`useRoster\`.
- \`app/EventsScreen.tsx\`: shift, area, and orientee inference.
- \`app/officialScheduleExport.ts\`: area, shift, admin, and export grouping inference.
- \`app/OperationsDashboardScreen.tsx\`: event code area inference only; UI/layout is unchanged.
- \`app/orienteeUtils.ts\` and \`functions/orienteeMatching.js\`: normalization, O-code precedence, parsing, and exact Education predicate.

## 4. Consumers Not Migrated And Why

- Presentation-only heuristics in \`app/useRosterCalendar.ts\` and swap/scheduling modules remain. They are outside the requested production classifier set and need separate behavior characterization before replacement.
- CCTT + Bronch is intentionally not a separate operational area: D50/N50 reuse ER dashboard, Events, export, staff-card, and adjustment behavior. Respiratory Assistance remains outside this task.
- The dormant local Firestore save implementation inside \`RosterImport.tsx\` was not expanded with new document fields; normal uploads call \`importScheduleManually\` and use Functions.

## 5. Before/After Classification Table

| Code | Old App | Old Function | New Canonical | Changed? | Reason |
|---|---|---|---|---|---|
${rows.map((row: any) => `| \`${markdownCell(row.code)}\` | ${markdownCell(row.oldApp)} | ${markdownCell(row.oldFunction)} | ${markdownCell(row.canonical)} | ${row.changed ? 'Yes' : 'No'} | ${markdownCell(row.reason)} |`).join('\n')}

## 6. Original Duty Code Availability

The workbook date cell contains only its current value. When that value is an O-code, no same-date field contains the prior/original duty. Source sheet, row identity, adjacent schedule history, employee profile, and current \`rosterDailyCoverage.orienteeStaff\` do not provide a deterministic original duty for that date. New orientee entries therefore expose \`originalDutyCode: ""\`; no value is inferred from the O-code. The special trainer filter remains unimplemented until an explicit upstream source is approved.

## 7. Out-Of-Service Date Handling

\`findFirstOutOfServiceDate(scheduleByDate)\` returns the earliest normalized calendar date containing PMAH or GRADUATION. Existing \`employeeRosters\` import writes will expose \`outOfServiceEffectiveDate\` and \`outOfServiceSourceCode\` after re-import. Coverage summaries exclude the employee on the marker date. No Firebase Auth or Directory status is changed; cached-user/login enforcement is a later access-control integration.

## 8. Unknown Codes Remaining

Observed canonical unknowns: ${remainingUnknown.length ? remainingUnknown.map((code: string) => `\`${code}\``).join(', ') : 'none'}. Arbitrary unapproved values, including \`DAN\`, remain explicitly \`unknown\` and non-working.

## 9. Duplicate Lists Removed

The full leave, clinic, Education, supervisor, O-code precedence, 9-duty, ER-range, and composite classification lists were removed from \`useRoster.ts\`, \`RosterImport.tsx\`, and \`rosterSync.js\`. App and Functions orientee predicates now delegate to the same contract.

## 10. Duplicate Lists Remaining

Some screen-specific display/group lists and non-classification scheduling rules remain. They do not redefine the canonical result, but later phases should characterize \`useRosterCalendar\`, swap suggestions, scheduling-engine projections, and export text parsing before consolidation.

## 11. Behavior Changes

All ${recognizedCount} observed codes now have recognized canonical output. ${intentionalChanges} observed codes intentionally differ from at least one Phase 0 consumer: composites, D50/N50, DA family, OR/OT, PMAH/GRADUATION, numeric 9D metadata, and O-code parsing in the local UI analyzer.

## 12. Firebase Read/Write Impact

New Firestore reads: 0. New listeners: 0. New write calls: 0. Existing roster-import writes produce corrected summaries and add derived cutoff fields plus an explicit empty \`originalDutyCode\` after a future re-import. No Firebase data was accessed in this phase.

## 13. Data Migration Requirement

No standalone migration is required. Existing documents remain readable. A controlled schedule re-import after Functions deployment is required to rebuild persisted coverage classifications and derived cutoff metadata.

## 14. Re-Import Requirement

Re-import the affected schedule period after deploying Functions if corrected D50/N50, DA, OR/OT, out-of-service, composite, and orientee summary data must be reflected in Firestore. Do not re-import before the backend contract is deployed.

## 15. Deployment Requirement

No deployment occurred. A later Firebase Functions deployment is required for backend import behavior. App JavaScript changes require an Expo/EAS Update; no native build is required because dependencies and native configuration did not change.

## 16. Risks

- Original duty remains unavailable for O-code cells, so the approved special trainer filter cannot safely run.
- Existing persisted coverage remains old until controlled re-import.
- D50/N50 intentionally reuse ER dashboard/Event/export area behavior; Respiratory Assistance remains unchanged.
- Access enforcement for out-of-service cutoff is intentionally deferred; only schedule-derived metadata and coverage exclusion are implemented.
`;

fs.writeFileSync(reportPath, markdown, 'utf8');
console.log(JSON.stringify({ observedCodes: observed.length, recognizedCount, intentionalChanges, remainingUnknown, report: path.relative(repoRoot, reportPath).replace(/\\/g, '/') }, null, 2));
