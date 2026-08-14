'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const screenPath = path.join(root, 'app', 'NewRequestScreen.tsx');
const calendarPath = path.join(root, 'app', 'components', 'DutySyncDateRangeCalendar.tsx');
const corePath = path.join(root, 'app', 'dateRange', 'dateRangeCalendarCore.ts');

for (const file of [screenPath, calendarPath, corePath]) {
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);
}

const screen = fs.readFileSync(screenPath, 'utf8');
const calendar = fs.readFileSync(calendarPath, 'utf8');
const core = fs.readFileSync(corePath, 'utf8');
let assertions = 0;

function check(value, label) {
  assert.ok(value, label);
  assertions += 1;
}
function has(source, text, label) { check(source.includes(text), label); }
function lacks(source, text, label) { check(!source.includes(text), label); }
function count(source, text) { return source.split(text).length - 1; }

// Shared cross-platform range calendar replaces the two native request pickers.
has(screen, "import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';", 'shared range calendar import is present');
lacks(screen, "./components/SemanticDateTimePicker", 'native semantic date picker import is removed from request creation');
lacks(screen, '<DateTimePicker', 'request creation mounts no native DateTimePicker');
check(count(screen, '<DutySyncDateRangeCalendar') === 1, 'request creation mounts exactly one shared range-calendar surface');
has(screen, "const [activeRangeField, setActiveRangeField] = useState<'start' | 'end' | null>(null);", 'single calendar-open state is used');
has(screen, "onPress={() => setActiveRangeField('start')}", 'From uses the shared calendar');
has(screen, "onPress={() => setActiveRangeField('end')}", 'To uses the shared calendar');
has(screen, 'initialField={activeRangeField}', 'the shared calendar opens on the requested field');
has(screen, 'onClose={() => setActiveRangeField(null)}', 'calendar close clears the single active state');
has(screen, 'setActiveRangeField(null);\n    setReviewing(true);', 'review transition closes the calendar first');

// Atomic request range application.
has(screen, 'function applyRequestedRange(fromDate: Date, toDate: Date)', 'range is applied through one atomic handler');
has(screen, 'requestedStart.setHours(12, 0, 0, 0);', 'requested start preserves noon normalization');
has(screen, 'requestedEnd.setHours(12, 0, 0, 0);', 'requested end preserves noon normalization');
has(screen, 'setRequestedStartDate(requestedStart);', 'requested start is preserved separately');
has(screen, 'setRequestedEndDate(requestedEnd);', 'requested end is preserved separately');

// Days Off remains the selected calendar range without business-rule changes.
has(screen, 'setStartDate(requestedStart);', 'Days Off start remains the selected requested date');
has(screen, 'setEndDate(requestedEnd);', 'Days Off end remains the selected requested date');
has(screen, "requestType === 'days_off' && daysOffLimit > 0 && totalDays > daysOffLimit", 'Days Off duration limit remains enforced');
has(screen, "checkPersonnelFileRequestAllowed(user, 'days_off')", 'Days Off personnel-file gate remains enforced');

// Vacation retains the existing Sunday-Thursday operational transformation.
has(screen, 'const operationalStart = adjustVacationStartToSunday(requestedStart);', 'Vacation still adjusts requested start to operational Sunday');
has(screen, 'const requestedOperationalEnd = adjustVacationEndToThursday(requestedEnd);', 'Vacation still adjusts requested end to operational Thursday');
has(screen, 'requestedOperationalEnd < operationalStart', 'Vacation protects an adjusted end before operational start');
has(screen, 'endOfOperationalWeek(operationalStart)', 'Vacation fallback still closes the operational week on Thursday');
has(screen, "adjustedToOperationalWeek: requestType === 'vacation'", 'stored Vacation adjustment marker remains unchanged');
has(screen, 'requestedStartDate: requestedStartDate ? isoDate(requestedStartDate) : isoDate(startDate!)', 'requested Vacation start write contract remains unchanged');
has(screen, 'requestedEndDate: requestedEndDate ? isoDate(requestedEndDate) : isoDate(endDate!)', 'requested Vacation end write contract remains unchanged');

// Firestore document contract and request flow remain unchanged.
has(screen, "addDoc(collection(db, 'requests'), {", 'request write stays on the requests collection');
has(screen, 'startDate: isoDate(startDate!)', 'operational start write is unchanged');
has(screen, 'endDate: isoDate(endDate!)', 'operational end write is unchanged');
has(screen, 'from: isoDate(startDate!)', 'from alias write is unchanged');
has(screen, 'to: isoDate(endDate!)', 'to alias write is unchanged');
has(screen, "status: 'Pending'", 'new request status remains Pending');
has(screen, "timeline: [makeTimelineEvent('submitted', 'Submitted', submittedBy)]", 'submitted timeline contract is unchanged');

// The shared calendar remains React Native only and range-safe.
lacks(calendar, '@react-native-community/datetimepicker', 'shared calendar does not depend on native DateTimePicker');
lacks(calendar, '<Modal', 'shared calendar does not create a nested modal');
has(calendar, "mode?: 'range' | 'single';", 'shared calendar retains range and single modes');
has(calendar, "initialField?: DateRangeCalendarField;", 'shared calendar supports opening at From or To');
has(calendar, 'onApplyRange?: (startDate: Date, endDate: Date) => void;', 'shared calendar returns both dates together');
has(core, 'if (!current.startDate || compareCalendarDates(candidate, current.startDate) < 0)', 'end-before-start selection safely restarts the range');
has(core, 'return difference < 0 ? 0 : difference + 1;', 'inclusive range-day calculation remains guarded');
has(core, 'for (let index = 0; index < 42; index += 1)', 'calendar grid uses a bounded six-week render');

console.log(`REQUESTS DATE RANGE CALENDAR REGRESSION: PASS (${assertions} assertions)`);
