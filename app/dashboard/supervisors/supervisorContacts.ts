export const SUPERVISOR_CONTACTS = Object.freeze({
  adultCc: Object.freeze({
    actionLabel: 'Call Adult CC',
    accessibilityLabel: 'Call Adult CC Supervisor',
    confirmationTitle: 'Call Adult CC Supervisor?',
    phoneNumber: '+966539418025',
  }),
  pediatricCc: Object.freeze({
    actionLabel: 'Call Pediatric CC',
    accessibilityLabel: 'Call Pediatric CC Supervisor',
    confirmationTitle: 'Call Pediatric CC Supervisor?',
    phoneNumber: '+966539417255',
  }),
  generalCare: Object.freeze({
    actionLabel: 'Call General Care',
    accessibilityLabel: 'Call General Care Supervisor',
    confirmationTitle: 'Call General Care Supervisor?',
    phoneNumber: '+966539418024',
  }),
});

export type SupervisorContact = (typeof SUPERVISOR_CONTACTS)[keyof typeof SUPERVISOR_CONTACTS];

export function createSupervisorCallUrl(phoneNumber: string) {
  return `tel:${String(phoneNumber || '').trim()}`;
}
