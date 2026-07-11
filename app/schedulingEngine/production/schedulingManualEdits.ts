import type { AuditActor, ManualEdit, ScheduleAssignment } from './schedulingBusinessTypes';

export function applyManualAssignmentEdit(input: { assignments: ScheduleAssignment[]; assignmentId: string; patch: Partial<Pick<ScheduleAssignment, 'employeeId' | 'employeeName' | 'workforceGroup' | 'homeArea' | 'assignedArea' | 'isCrossCoverage' | 'crossCoverageDirection' | 'crossCoverageReason' | 'unit' | 'code' | 'shift' | 'date' | 'locked'>>; reason: string; actor: AuditActor }): { assignments: ScheduleAssignment[]; edit: ManualEdit } {
  const reason = String(input.reason || '').trim();
  if (!reason) throw new Error('Explain why this scheduling rule override is needed.');
  const index = input.assignments.findIndex((item) => item.assignmentId === input.assignmentId);
  if (index < 0) throw new Error('The assignment could not be found.');
  const before = input.assignments[index];
  const after: ScheduleAssignment = { ...before, ...input.patch, employeeId: String(input.patch.employeeId ?? before.employeeId), source: 'manual', overrideReason: reason, updatedBy: input.actor.employeeId || input.actor.email || 'authorized user', updatedAt: new Date().toISOString() };
  const assignments = [...input.assignments]; assignments[index] = after;
  return { assignments, edit: { editId: `edit:${Date.now()}:${before.assignmentId}`, assignmentId: before.assignmentId, before, after, reason, actor: input.actor.employeeId || input.actor.email || 'authorized user', createdAt: after.updatedAt || new Date().toISOString() } };
}

export function undoManualAssignmentEdit(assignments: ScheduleAssignment[], edit: ManualEdit): ScheduleAssignment[] {
  if (!edit.before) return assignments.filter((item) => item.assignmentId !== edit.assignmentId);
  const index = assignments.findIndex((item) => item.assignmentId === edit.assignmentId);
  if (index < 0) return [...assignments, edit.before];
  const next = [...assignments]; next[index] = edit.before; return next;
}

export function addManualAssignment(input: { assignments: ScheduleAssignment[]; assignment: ScheduleAssignment; reason: string; actor: AuditActor }): { assignments: ScheduleAssignment[]; edit: ManualEdit } {
  if (input.assignments.some((item) => item.employeeId === input.assignment.employeeId && item.date === input.assignment.date)) throw new Error('This employee already has an assignment on that date.');
  const createdAt = new Date().toISOString();
  const after: ScheduleAssignment = { ...input.assignment, source: 'manual', overrideReason: input.reason || null, updatedBy: input.actor.employeeId || input.actor.email || 'authorized-user', updatedAt: createdAt };
  return {
    assignments: [...input.assignments, after],
    edit: { editId: `manual-add:${after.assignmentId}:${createdAt}`, assignmentId: after.assignmentId, before: null, after, reason: input.reason || 'Schedule adjustment', actor: input.actor.employeeId || input.actor.email || 'authorized-user', createdAt },
  };
}
