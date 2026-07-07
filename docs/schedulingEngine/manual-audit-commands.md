# Scheduling Engine Manual Audit Commands

Run from project root:

```powershell
cd C:\projects\DutySync
```

## Git Status

```powershell
git status --short
```

## TypeScript Check

```powershell
npx tsc --noEmit
```

## Review Diff

```powershell
git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx docs/schedulingEngine
```

## List Scheduling Files

```powershell
Get-ChildItem app\schedulingEngine | Sort-Object Name | Select-Object Name
```

## Firebase / Firestore Search

```powershell
Select-String -Path app\schedulingEngine\*.ts -Pattern "firebase|firestore|getFirestore|setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction" -CaseSensitive:$false
```

Expected:

```text
No active Firebase import or write operation in app/schedulingEngine.
```

## Blocked Collection Search

```powershell
Select-String -Path app\schedulingEngine\*.ts,app\*.tsx -Pattern "schedulingV1_employees" -CaseSensitive:$false
```

Expected:

```text
No schedulingV1_employees collection.
```

## Feature Flags Check

```powershell
Get-Content app\schedulingEngine\features.ts
```

Expected:

```text
All scheduling feature flags false.
```

## Existing Behavior Touch Check

```powershell
git diff --name-only
```

Confirm these are not changed by Scheduling Engine work unless explicitly intended:

```text
app/components/RosterImport.tsx
app/useRoster.ts
app/useEmployees.ts
app/OperationsDashboardScreen.tsx
functions/
```

## Employee ID Safety Search

```powershell
Select-String -Path app\schedulingEngine\*.ts -Pattern "employeeIdNormalized|documentId" -CaseSensitive:$false
```

Expected:

```text
employeeId raw string is document ID.
employeeIdNormalized is search/matching only.
```
