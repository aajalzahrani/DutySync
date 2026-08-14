import { validateEducationalActivityDraft } from './educationalActivityDomain';
import { EducationalActivityDraft } from './educationalActivityTypes';

export const EDUCATIONAL_CREATE_STEP_COUNT = 6;
export const EDUCATIONAL_CREATE_REVIEW_STEP = EDUCATIONAL_CREATE_STEP_COUNT - 1;

export function educationalDraftValidationStep(message: string): number {
  if (/Activity Title|Activity Description/i.test(message)) return 0;
  if (/Organizer|Speaker/i.test(message)) return 1;
  if (/date range|End Date|weekday|session date|session time|Session end time|duplicate session times|Session times cannot overlap|Attendees per Session|Add at least one session|Activities can contain up to/i.test(message)) return 2;
  if (/Target Audience|Activity Location|Online Meeting Link|Booking Deadline/i.test(message)) return 3;
  if (/Auto Enrollment|maximum number of approved extra attendees|fixed attendance window|Minimum attendance/i.test(message)) return 4;
  return EDUCATIONAL_CREATE_REVIEW_STEP - 1;
}

export function educationalDraftStepErrors(
  draft: EducationalActivityDraft,
  step: number,
): string[] {
  return validateEducationalActivityDraft(draft).filter(
    (message) => educationalDraftValidationStep(message) === step,
  );
}
