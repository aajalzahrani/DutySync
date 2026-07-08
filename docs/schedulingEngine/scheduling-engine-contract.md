# Scheduling Engine Contract

Status: Locked contract for the real scheduling engine workflow.
Scope: Documentation only. No UI, no Firebase writes, no scheduler execution, and no production behavior changes.

## Core Direction

DutySync Scheduling Engine must follow a real workflow, not a simulator-first workflow:

1. Staff Directory
2. Scheduling Profiles
3. Booking / Availability
4. Scheduling Settings
5. Code Rules
6. Exceptions
7. Demand / Coverage Requirements
8. Period Overrides
9. Analyzer
10. Draft Schedule
11. Review Draft
12. Publish Readiness
13. Publish

Publishing is the final stage only. No current schedule mutation is allowed before explicit publish readiness and owner approval.

## Source of Truth Rules

### Staff Directory

Staff Directory is the source for employee identity and HR facts:

- Employee ID
- Name
- Status
- Position
- Department
- Section
- Working Areas
- Gender
- Religion group when available
- Manager data

Employee ID must always be handled as a string to preserve leading zeros.

### Book1

Book1 is migration/helper input only. It must not become the long-term scheduling source of truth.

### Scheduling Profile

Scheduling Profile is the source for scheduling decisions:

- Home Group
- Role
- Schedule Type
- Eligibility
- Deployment rules
- Shift pattern
- Review status

Department and Section are display/filter fields only. They must not decide Home Group.

Working Areas are suggestions only. They can help create an initial profile, but the confirmed Scheduling Profile is what the engine must use.

## Required Groups

The engine must support these schedule groups:

- CC_SHIFTS
- GC_SHIFTS
- CC_SUPERVISORS
- GC_SUPERVISORS
- AMBULATORY
- RESPIRATORY_EDUCATION
- RESPIRATORY_ASSISTANT
- ADMIN

Each group must eventually define:

- defaultScheduleType
- defaultTargetHours
- allowedCodes
- canReceiveCoverage
- canCrossCover
- canDeployRemainingToBedside
- defaultShiftPattern

## Religion Contract

Religion must be represented only as:

- Muslim
- Non-Muslim
- Unknown

Unknown is allowed as data, but must create Warning / Needs Review when Ramadan or religion-based rules are active.

## Settings Contract

Scheduling Settings must define the rules before any schedule is built:

- Organization Profile
- Schedule Groups
- Code Dictionary
- Coverage Requirements
- Cross Coverage Rules
- Leave & Course Rules
- Period Defaults

The engine must know code meaning before scheduling.

## Code Dictionary Contract

Code rules must support:

- D / N
- D1-D99
- N1-N99
- 9
- 9S
- DA
- Leave codes
- Course codes
- Markers

Each code must define:

- category
- hoursRule
- fixedHours when applicable
- countsEmployeeHours
- countsPatientCoverage
- countsAreaCoverage
- allowedGroups
- phase

## Booking / Availability Contract

Booking, leave requests, course requests, manual unavailable entries, and imported requests must become availability restrictions before scheduling.

Each availability item should resolve:

- employeeId
- employee name when available
- request type
- code
- start date
- end date
- status
- blocksScheduling
- dropWeekTarget
- source

## Exceptions Contract

Exceptions must be one section with two subtypes:

### Code Exceptions

Code Exceptions answer: who is allowed to cover this code?

Examples:

- D40 Female only
- N40 Female only
- ER excludes Assistant
- Bronch requires trained staff
- Supervisor code requires Supervisor

Suggested fields:

- code
- ruleType
- requiredGender
- requiredRole
- excludedRoles
- includedOnlyEmployees
- excludedEmployees
- notes
- active

### Employee Exceptions

Employee Exceptions answer: what can or cannot this employee cover?

Examples:

- Cannot cover D40/N40
- Cannot work Night
- Prefer D1/D2
- Avoid D44
- Unavailable for a date range

These map to profile eligibility:

- excludedCodes
- includedOnlyCodes
- excludedGroups
- excludedShifts
- preferredCodes
- avoidCodes

A future assignment is eligible only when both checks pass:

1. Code allows employee.
2. Employee allows code.

## Period Overrides / Ramadan Contract

Special periods must be explicit records, not general text.

Supported types:

- Ramadan
- Eid
- Low census
- Custom period

Ramadan must support:

- name
- start date
- end date
- appliesTo: Muslim / Non-Muslim / Unknown / All
- target hours override
- shift length override
- coverage override
- rest rules override
- course/leave rules override

Unknown religion during Ramadan must produce Warning / Needs Review.

## Demand / Coverage Requirements Contract

Demand is required before any useful scheduling.

Demand must define:

- date
- group
- shift
- code / area
- minimum required
- preferred required
- maximum
- required role
- gender requirement
- critical flag
- active flag

Without Demand, Draft Scheduler must not be considered ready.

## Analyzer Contract

Analyzer runs before Draft Scheduler.

It checks readiness only. It must not build a schedule, write assignments, or publish.

Analyzer must check:

- Staff Directory readiness
- Confirmed profiles
- Unassigned Home Groups
- Unknown religion with Ramadan
- Booking conflicts
- Missing demand
- Impossible code exceptions
- Shortage by group
- Shortage by gender requirement
- Missing code rules
- Invalid profiles
- Over/under target projections

Result:

- Ready
- Ready with warnings
- Blocked

## Draft Scheduler Contract

Draft Scheduler builds a draft only.

It may use:

- Confirmed Scheduling Profiles
- Booking / Availability
- Demand
- Code Dictionary
- Code Exceptions
- Employee Exceptions
- Period Overrides
- Schedule Groups
- Rules

It outputs:

- Draft assignments
- Unfilled requirements
- Conflicts
- Warnings
- Coverage result
- Employee hours
- Target balance

Draft Scheduler must not replace or mutate the current published schedule.

## Review Draft Contract

Review Draft must let the owner inspect the draft by:

- Date
- Group
- Shift
- Employee
- Coverage status
- Conflicts
- Warnings

Future actions may include:

- Move employee
- Swap shift
- Lock assignment
- Remove assignment
- Fill gap
- Add note
- Re-run selected area

## Publish Contract

Publish is the last stage only.

Before Publish, the app must verify:

- No critical conflicts
- No uncovered critical codes
- Required approvals complete
- Draft version locked
- Owner confirmed
- Audit summary ready
- Rollback plan ready

Real publish requires:

- Firebase write design
- Audit log
- Versioning
- Rollback
- Permissions
- Explicit owner confirmation

No current schedule mutation is allowed before this stage.

## Safety Rules For Every Sprint

Every sprint must have:

- Clear scope
- Allowed files
- Forbidden files
- No unrelated changes
- Typecheck
- Smoke / review
- Codex review
- Independent commit

Do not proceed to the next sprint unless the current sprint passes.
