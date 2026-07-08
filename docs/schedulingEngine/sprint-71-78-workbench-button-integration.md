# Sprint 71-78 - Workbench Button Integration + Owner-only Safe Navigation

## Scope
Adds the first real owner-only button from the Scheduling Engine Workbench into the read-only scheduling preview screen.

## Safety guarantees
- Owner-only entry.
- Preview route is read-only.
- Save draft remains locked.
- Publish remains locked.
- No Firebase writes.
- No schedule publish.
- No current schedule behavior changes.

## Added/changed
- Registers `SchedulingRunPreview` route in `App.tsx`.
- Adds a read-only preview CTA to `SchedulingEngineWorkbenchScreen`.
- Adds smoke coverage for the button/route gate contract.

## Next phase
Real Preview Data Adapter: connect the preview route to a real run package while keeping save/publish locked.
