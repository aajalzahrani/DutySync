export type ApprovedScheduleExportScope = 'schedule' | 'summary' | 'full';

export type ApprovedScheduleExportModel = {
  title: string;
  startDate: string;
  endDate: string;
  revisionNumber: number;
  summaryRows: Array<[string, string | number]>;
  scheduleSections: Array<{
    title: string;
    group: 'CC' | 'GC';
    shift: 'Day' | 'Night';
    dates: string[];
    rows: Array<{ employeeName: string; employeeId: string; homeArea: string; crossCoverageShifts: number; assignments: string[] }>;
  }>;
  issues: Array<{ category: string; issue: string; explanation: string }>;
  otherPlans: Array<{ employeeId: string; title: string; reason: string; segmentId: string; startDate: string; endDate: string; shift: string; effectType: string; effectScope: string; active: boolean }>;
};

function dateRange(startDate: string, endDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return [];
  const result: string[] = [];
  for (let time = Date.parse(`${startDate}T12:00:00Z`); time <= Date.parse(`${endDate}T12:00:00Z`); time += 86_400_000) result.push(new Date(time).toISOString().slice(0, 10));
  return result;
}

export function buildApprovedScheduleExportModel(draft: any, scope: ApprovedScheduleExportScope): ApprovedScheduleExportModel {
  if (!draft || !['approvedNotPublished', 'published'].includes(draft.status) || !draft.approvedVersionId || !draft.approvedSnapshotHash) throw new Error('Only the exact approved schedule can be exported as final.');
  const startDate = String(draft.inputSnapshot?.period?.startDate || '');
  const endDate = String(draft.inputSnapshot?.period?.endDate || '');
  const dates = dateRange(startDate, endDate);
  const report = draft.productionReport || {};
  const assignments = Array.isArray(draft.assignments) ? draft.assignments.filter((item: any) => item?.status !== 'removed') : [];
  const scheduleSections = (['CC', 'GC'] as const).flatMap((group) => (['Day', 'Night'] as const).flatMap((shift) => {
    const selected = assignments.filter((item: any) => (item.assignedArea || item.workforceGroup || String(item.homeGroup || '').replace('_SHIFTS', '')) === group && item.shift === shift);
    const employees = new Map<string, { employeeName: string; employeeId: string; homeArea: string; crossCoverageShifts: number; values: Record<string, string> }>();
    selected.forEach((item: any) => {
      const employeeId = String(item.employeeId || '').trim();
      const current = employees.get(employeeId) || { employeeName: String(item.employeeName || item.displayName || '').trim(), employeeId, homeArea: String(item.homeArea || item.workforceGroup || '').replace('_SHIFTS', ''), crossCoverageShifts: 0, values: {} };
      current.values[String(item.date)] = `${String(item.code || '')}${item.isCrossCoverage ? '*' : ''}`;
      if (item.isCrossCoverage) current.crossCoverageShifts += 1;
      employees.set(employeeId, current);
    });
    if (!employees.size) return [];
    return [{ title: `${group} ${shift}`, group, shift, dates, rows: [...employees.values()].sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en')).map((employee) => ({ employeeName: employee.employeeName, employeeId: employee.employeeId, homeArea: employee.homeArea, crossCoverageShifts: employee.crossCoverageShifts, assignments: dates.map((date) => employee.values[date] || 'O') })) }];
  }));
  const summaryRows: Array<[string, string | number]> = scope === 'schedule' ? [] : [
    ['Status', draft.status === 'published' ? 'Published' : 'Approved - Not Published'],
    ['Schedule period', `${startDate} to ${endDate}`],
    ['Revision', Number(draft.revisionNumber) || 1],
    ['Approved by', String(draft.approvedByName || draft.approvedBy || 'Owner')],
    ['CC employees', Number(report.workforce?.cc) || 0],
    ['GC employees', Number(report.workforce?.gc) || 0],
    ['Exact capacity hours', Number(report.capacity?.exactHours) || 0],
    ['Rounded target shifts', Number(report.capacity?.roundedShifts) || 0],
    ['Rounding balance hours', Number(report.capacity?.roundingBalanceHours) || 0],
    ['Period exclusion hours', Number(report.capacity?.periodExclusionHours) || 0],
    ['Minimum coverage shifts', Number(report.minimumRequiredShifts) || 0],
    ['Maximum desired shifts', Number(report.maximumDesiredShifts) || 0],
    ['Assignments', assignments.length],
    ['Minimum coverage gaps', Array.isArray(report.coverage) ? report.coverage.filter((item: any) => item.minimumShortage > 0).length : 0],
    ['Cross Coverage mode', String(report.crossCoverage?.mode || draft.inputSnapshot?.settings?.crossCoverageMode || 'Minimum Coverage Only')],
    ['Shortage before Cross Coverage', Number(report.crossCoverage?.shortageBefore) || 0],
    ['Shortage after Cross Coverage', Number(report.crossCoverage?.shortageAfter) || 0],
    ['CC to GC assignments', Number(report.crossCoverage?.ccToGcAssignments) || 0],
    ['GC to CC assignments', Number(report.crossCoverage?.gcToCcAssignments) || 0],
    ['Manual overrides', Array.isArray(draft.manualEdits) ? draft.manualEdits.length : 0],
    ['Other Plan segments', Array.isArray(draft.inputSnapshot?.otherPlans) ? draft.inputSnapshot.otherPlans.reduce((sum: number, plan: any) => sum + (Array.isArray(plan.segments) ? plan.segments.length : 0), 0) : 0],
  ];
  const issues = scope === 'full' && Array.isArray(report.issues) ? report.issues.map((item: any) => ({ category: item.severity === 'blocker' ? 'Must Fix' : item.severity === 'warning' ? 'Review Recommended' : 'Information', issue: String(item.title || ''), explanation: String(item.explanation || '') })) : [];
  const otherPlans = scope === 'full' && Array.isArray(draft.inputSnapshot?.otherPlans) ? draft.inputSnapshot.otherPlans.flatMap((plan: any) => (Array.isArray(plan.segments) ? plan.segments : []).map((segment: any) => ({ employeeId: String(plan.employeeId || ''), title: String(plan.title || ''), reason: String(plan.reason || ''), segmentId: String(segment.segmentId || ''), startDate: String(segment.startDate || ''), endDate: String(segment.endDate || ''), shift: String(segment.shift || ''), effectType: String(segment.effectType || ''), effectScope: [...(segment.affectedCodes || []), ...(segment.affectedAreas || [])].join(', '), active: plan.active !== false && segment.active !== false }))) : [];
  return { title: 'DutySync Approved Schedule', startDate, endDate, revisionNumber: Number(draft.revisionNumber) || 1, summaryRows, scheduleSections, issues, otherPlans };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildApprovedSchedulePdfHtml(model: ApprovedScheduleExportModel): string {
  const summary = model.summaryRows.length ? `<section class="page"><h1>${escapeHtml(model.title)}</h1><table class="summary">${model.summaryRows.map((row) => `<tr><th>${escapeHtml(row[0])}</th><td>${escapeHtml(row[1])}</td></tr>`).join('')}</table></section>` : '';
  const schedule = model.scheduleSections.flatMap((section) => {
    const pages: string[] = [];
    for (let offset = 0; offset < section.dates.length; offset += 14) {
      const dateChunk = section.dates.slice(offset, offset + 14);
      const body = section.rows.map((row) => `<tr><td>${escapeHtml(row.employeeName)}</td><td>${escapeHtml(row.employeeId)}</td><td>${escapeHtml(row.homeArea)}</td><td>${row.crossCoverageShifts}</td>${dateChunk.map((_, index) => `<td>${escapeHtml(row.assignments[offset + index])}</td>`).join('')}</tr>`).join('');
      pages.push(`<section class="page"><h2>${escapeHtml(section.title)} - ${dateChunk[0]} to ${dateChunk[dateChunk.length - 1]}</h2><p>* Cross Coverage assignment</p><table><thead><tr><th>Employee</th><th>ID</th><th>Home Area</th><th>Cross</th>${dateChunk.map((date) => `<th>${date.slice(5)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></section>`);
    }
    return pages;
  }).join('');
  const issues = model.issues.length ? `<section class="page"><h2>Issues and Overrides</h2><table><thead><tr><th>Category</th><th>Issue</th><th>Explanation</th></tr></thead><tbody>${model.issues.map((item) => `<tr><td>${escapeHtml(item.category)}</td><td>${escapeHtml(item.issue)}</td><td>${escapeHtml(item.explanation)}</td></tr>`).join('')}</tbody></table></section>` : '';
  const plans = model.otherPlans.length ? `<section class="page"><h2>Other Plans</h2><table><thead><tr><th>Employee ID</th><th>Plan</th><th>Reason</th><th>Dates</th><th>Shift</th><th>Effect</th><th>Scope</th><th>Status</th></tr></thead><tbody>${model.otherPlans.map((item) => `<tr><td>${escapeHtml(item.employeeId)}</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.reason)}</td><td>${escapeHtml(`${item.startDate} to ${item.endDate}`)}</td><td>${escapeHtml(item.shift)}</td><td>${escapeHtml(item.effectType)}</td><td>${escapeHtml(item.effectScope)}</td><td>${item.active ? 'Active' : 'Inactive'}</td></tr>`).join('')}</tbody></table></section>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,sans-serif;color:#10213d}section.page{page-break-after:always}h1,h2{margin:0 0 12px}table{border-collapse:collapse;width:100%;font-size:8px}th,td{border:1px solid #aeb8c4;padding:4px;text-align:center}th{background:#10213d;color:white}.summary{font-size:11px;max-width:760px}.summary th{text-align:left;width:45%}.summary td{text-align:left}</style></head><body>${summary}${schedule}${plans}${issues}</body></html>`;
}
