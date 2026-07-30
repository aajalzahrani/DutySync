export type Wave0Case = {
  id: string;
  name: string;
  runtimeIds: string[];
};

export const WAVE0_CASES: Record<string, Wave0Case> = {
  'W0-001': {
    id: 'W0-001',
    name: 'Clean install and first launch',
    runtimeIds: ['IOS-RUNTIME-0027'],
  },
  'W0-002': {
    id: 'W0-002',
    name: 'Onboarding to login',
    runtimeIds: ['IOS-RUNTIME-0027', 'IOS-RUNTIME-0024'],
  },
  'W0-003': {
    id: 'W0-003',
    name: 'Synthetic Demo login',
    runtimeIds: ['IOS-RUNTIME-0024', 'IOS-RUNTIME-0021'],
  },
  'W0-004': {
    id: 'W0-004',
    name: 'Logout and authenticated back prevention',
    runtimeIds: ['IOS-RUNTIME-0033', 'IOS-RUNTIME-0024'],
  },
  'W0-005': {
    id: 'W0-005',
    name: 'Version and build',
    runtimeIds: ['IOS-RUNTIME-0024', 'IOS-RUNTIME-0033'],
  },
  'W0-006': {
    id: 'W0-006',
    name: 'Safe Area, status bar, home indicator, and tabs',
    runtimeIds: [
      'IOS-RUNTIME-0021',
      'IOS-RUNTIME-0039',
      'IOS-RUNTIME-0005',
      'IOS-RUNTIME-0018',
      'IOS-RUNTIME-0008',
      'IOS-RUNTIME-0033'
    ],
  },
  'W0-008': {
    id: 'W0-008',
    name: 'Keyboard and multi-field form visibility',
    runtimeIds: ['IOS-RUNTIME-0024'],
  },
  'W0-009': {
    id: 'W0-009',
    name: 'iOS swipe back',
    runtimeIds: ['IOS-RUNTIME-0024'],
  },
  'W0-017': {
    id: 'W0-017',
    name: 'Foreground, background, and resume',
    runtimeIds: ['IOS-RUNTIME-0021'],
  },
  'W0-019': {
    id: 'W0-019',
    name: 'Arabic and mixed-script input',
    runtimeIds: ['IOS-RUNTIME-0024'],
  },
  'W0-020': {
    id: 'W0-020',
    name: 'Leading-zero employee ID input',
    runtimeIds: ['IOS-RUNTIME-0024'],
  },
  'W0-021': {
    id: 'W0-021',
    name: 'EmployeeSearchPicker open, search, select, and close',
    runtimeIds: ['IOS-RUNTIME-0039'],
  },
  'W0-022': {
    id: 'W0-022',
    name: 'EmployeeSearchPicker accessibility contract',
    runtimeIds: ['IOS-RUNTIME-0039'],
  },
  'W0-024': {
    id: 'W0-024',
    name: 'Respiratory Equipment camera permission',
    runtimeIds: ['IOS-RUNTIME-0042'],
  },
};

export function wave0CaseFromTitle(title: string): Wave0Case | undefined {
  const id = title.match(/\[(W0-\d{3})\]/)?.[1];
  return id ? WAVE0_CASES[id] : undefined;
}
