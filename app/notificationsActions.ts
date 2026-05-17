import { sendPushNotificationToEmployee } from './usePushNotifications';

export async function notifyRequestApproved(request: any) {
  if (!request?.employeeDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(request.employeeDocId),
    title: 'Request Approved',
    body: 'Your request has been approved.',
    eventType: 'approval',
    data: {
      requestId: String(request.id || ''),
    },
  });
}

export async function notifyRequestRejected(request: any) {
  if (!request?.employeeDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(request.employeeDocId),
    title: 'Request Rejected',
    body: 'Your request has been rejected.',
    eventType: 'rejection',
    data: {
      requestId: String(request.id || ''),
    },
  });
}

export async function notifySwapRequest(targetEmployeeDocId: string, requestId: string) {
  if (!targetEmployeeDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(targetEmployeeDocId),
    title: 'Swap Request',
    body: 'You have a new swap request.',
    eventType: 'swap',
    data: {
      requestId: String(requestId || ''),
    },
  });
}

export async function notifySwapApproved(request: any) {
  if (!request?.employeeDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(request.employeeDocId),
    title: 'Swap Approved',
    body: 'Your swap request has been approved.',
    eventType: 'swap',
    data: {
      requestId: String(request.id || ''),
    },
  });
}

export async function notifySwapRejected(request: any) {
  if (!request?.employeeDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(request.employeeDocId),
    title: 'Swap Rejected',
    body: 'Your swap request has been rejected.',
    eventType: 'swap',
    data: {
      requestId: String(request.id || ''),
    },
  });
}

export async function notifyNewBooking(approverDocId: string, bookingId: string) {
  if (!approverDocId) return;

  await sendPushNotificationToEmployee({
    employeeDocId: String(approverDocId),
    title: 'New Booking Request',
    body: 'A new vacation booking requires approval.',
    eventType: 'booking',
    data: {
      bookingId: String(bookingId || ''),
    },
  });
}