# Dashboard Approved Business Rules Baseline

This document records product-owner-approved dashboard rules only. It does not claim that the current application implements them.

## Manual Trainer Selection

- The orientee and trainer must use the same selected date.
- The trainer must match the orientee's effective shift.
- Area does not restrict manual trainer selection.
- Cross-area manual trainer selection is allowed.
- The same trainer may be assigned to multiple orientees.

## Original Duty Code And Special 9-Duty

- The special trainer filter is determined only from the orientee's original schedule duty code.
- It must not be derived from the O-code or from any number/text following `O`.
- A 9-duty code starts with `9`; merely containing `9` is not sufficient.
- The original duty code means the duty code assigned to the orientee before it is represented by an O-code for training linkage.

### Pending final roster census approval

The provisional 9-duty-equivalent list is:

- Any original duty code beginning with `9`
- `ED`
- `P1`
- `P7`
- `P11`
- `P15`
- `RH1`
- `BR1`
- `C1`

No additional code is approved by the Phase 0 census alone.

## Education

- Education includes all valid O-codes from all areas.
- Night-target orientees remain visible and must be labelled Night.
- An Education `9D` duty is valid only when `9D` is followed by at least one digit.
- `Today 9D` uses the Asia/Riyadh calendar date, not the operational service date.

## Load Stats

- Load Stats context is exact date plus shift/period plus group/area.
- There is no carry-over and no latest/previous fallback.
- A missing exact document means zero or not submitted.
- RACD/`C1` support is deferred to a later phase.
- Editing roles are `owner`, `operation`, `supervisor`, and `line_manager`.

## Safe Area

- The current iPhone-safe implementation is the baseline.
- Existing `SafeAreaView`, inset, status-bar, and bottom-padding behavior must not be removed or simplified during dashboard work.
