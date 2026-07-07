// Notifications are now centralized through Firestore `notifications` documents.
// Cloud Function `sendPushOnNotificationCreated` is the single sender for Expo Push
// and the single updater for notification summaries. These helpers remain as no-op
// compatibility shims so older imports do not accidentally send duplicate pushes.

export async function notifyRequestApproved(_request: any) { return; }
export async function notifyRequestRejected(_request: any) { return; }
export async function notifySwapRequest(_targetEmployeeDocId: string, _requestId: string) { return; }
export async function notifySwapApproved(_request: any) { return; }
export async function notifySwapRejected(_request: any) { return; }
export async function notifyNewBooking(_approverDocId: string, _bookingId: string) { return; }
