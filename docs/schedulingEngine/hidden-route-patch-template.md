# Hidden Route Patch Template

This is a template only. Do not paste blindly.

## Intended Import

``tsx
import SchedulingProfileReviewPreviewScreen from "./app/SchedulingProfileReviewPreviewScreen";
``

## Intended Route Registration

Register only inside the existing internal/admin stack if owner-approved.

``tsx
<Stack.Screen
  name="SchedulingProfileReview"
  component={SchedulingProfileReviewPreviewScreen}
  options={{
    title: "Scheduling Profile Review",
    headerShown: true,
  }}
/>
``

## Required Guard

The screen itself is blocked while feature flag is false. Any menu/entry point must also call navigationGate before showing.

## Rollback

Remove the import and Stack.Screen, then run:

``powershell
npx tsc --noEmit
``
