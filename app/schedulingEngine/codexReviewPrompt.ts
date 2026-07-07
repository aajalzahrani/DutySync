export const SCHEDULING_CODEX_REVIEW_PROMPT = `
You are reviewing the DutySync / Staff Requests scheduling engine work after the latest hidden UI and read-only planning sprints.

REVIEW ONLY. DO NOT MODIFY CODE.

Scope:
- app/schedulingEngine/
- app/SchedulingProfileReviewScreen.tsx
- app/SchedulingProfileReviewPreviewScreen.tsx

Safety rules:
- No Firebase writes should exist.
- No Firebase imports should exist in app/schedulingEngine.
- No navigation wiring should expose the hidden screen yet.
- Feature flags should remain false by default.
- Staff Directory / existing employees remains the source of truth.
- Do not allow schedulingV1_employees.
- Scheduling-specific profile data should remain under schedulingV1_profiles.
- Employee ID must preserve leading zeros.
- employeeIdNormalized must not be used as primary document ID.
- Department/Section must not determine homeGroup.
- Existing confirmed profiles must not be overwritten by mapper logic.
- Auto scheduler must not exist yet.
- Current roster/sync/publish behavior must not be modified.

Commands to run:
- git status --short
- npx tsc --noEmit
- git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx
- Search for Firebase imports and write operations in app/schedulingEngine
- Search for schedulingV1_employees

Report sections:
1. Executive summary
2. Files reviewed
3. TypeScript status
4. Safety/isolation review
5. Feature flag review
6. Employee ID review
7. Mapper/review/controller flow review
8. Hidden UI review
9. Read-only planning review
10. Smoke test registry review
11. Risks found
12. Required fixes before hidden route
13. Required fixes before Firebase read-only
14. Required fixes before Firebase writes
15. Verdict: PASS / PASS WITH FIXES / FAIL
`.trim();

export function getSchedulingCodexReviewPrompt(): string {
  return SCHEDULING_CODEX_REVIEW_PROMPT;
}
