const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = process.cwd();
let assertions = 0;

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

function sha(relative) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relative))).digest('hex');
}

function pass(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  assertions += 1;
  console.log(`PASS: ${message}`);
}

const events = read('app/EventsScreen.tsx');
const pulse = read('app/operationsPulse/OperationsPulseContent.tsx');
const education = read('app/EducationalActivityEditorScreen.tsx');
const bookings = read('app/BookingsScreen.tsx');
const requests = read('app/NewRequestScreen.tsx');

pass(events.includes("import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';"), 'Events imports the shared DutySync range calendar');
pass(events.includes("const [customPicker, setCustomPicker] = useState<'start' | 'end' | null>(null);"), 'Events custom range keeps one active From/To field');
pass(events.includes('title="Custom Event Range"'), 'Events custom range uses the premium shared calendar surface');
pass(events.includes('subtitle="Choose the full reporting window in one calendar."'), 'Events custom range explains the one-calendar workflow');
pass(events.includes('initialField={customPicker}'), 'Events preserves the field the user opened');
pass(events.includes("const next = resolveEventRange('custom', new Date(), { startDate: nextStart, endDate: nextEnd });"), 'Events keeps canonical custom-range normalization');
pass(events.includes("setRangePreset('custom');"), 'Events keeps the existing custom preset state');
pass(events.includes('setRange(next);'), 'Events keeps the existing range state write');
const eventsCustomBlock = events.slice(events.indexOf('{!!customPicker && ('), events.indexOf('    </SafeAreaView>', events.indexOf('{!!customPicker && (')));
pass(!eventsCustomBlock.includes('<DateTimePicker'), 'Events Custom Range no longer mounts the native DateTimePicker');
pass(events.includes('<DateTimePicker'), 'Events native picker used by unrelated event creation remains intact');

pass(pulse.includes("import DutySyncDateRangeCalendar from '../components/DutySyncDateRangeCalendar';"), 'Pulse imports the shared DutySync range calendar');
pass(!pulse.includes('TextInput,'), 'Pulse Custom Range no longer needs manual date TextInput');
pass(!pulse.includes('placeholder="YYYY-MM-DD"'), 'Pulse removes manual YYYY-MM-DD entry from Custom Range');
pass(pulse.includes("const [customRangeField, setCustomRangeField] = useState<'start' | 'end' | null>(null);"), 'Pulse keeps one active custom range field');
pass(pulse.includes("setCustomRangeField(option.key === 'custom' ? 'start' : null);"), 'Pulse opens the calendar when Custom Range is selected and closes it for Period');
pass(pulse.includes('title="Pulse Custom Range"'), 'Pulse Custom Range uses the premium shared calendar');
pass(pulse.includes('onApplyCustom(toIsoDate(startDate), toIsoDate(endDate));'), 'Pulse applies canonical ISO dates from the shared calendar');
pass(pulse.includes('setCustomStart(nextStart);') && pulse.includes('setCustomEnd(nextEnd);'), 'Pulse preserves its committed custom Start and End state');
pass(pulse.includes('setRangeAnchorDate(nextStart <= nextEnd ? nextStart : nextEnd);'), 'Pulse preserves existing range anchor semantics');
pass(pulse.includes('setSelectedDate(nextStart <= nextEnd ? nextStart : nextEnd);'), 'Pulse preserves existing selected-date semantics');
pass(pulse.includes('resolvePulseRange(rangeAnchorDate, rangeMode, customStart, customEnd)'), 'Pulse canonical range resolver remains unchanged');
pass(!pulse.includes('applyRangeButton'), 'Pulse removes the duplicate outer Apply control because the calendar owns Apply');

pass(education.includes("import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';"), 'Educational Activity editor imports the shared DutySync range calendar');
pass(education.includes("const [creationRangeField, setCreationRangeField] = useState<'start' | 'end' | ''>('');"), 'Educational new creation has an isolated range-calendar state');
pass(education.includes("onPress={() => setCreationRangeField('start')}"), 'Educational new creation Start Date opens shared range selection');
pass(education.includes("onPress={() => setCreationRangeField('end')}"), 'Educational new creation End Date opens shared range selection');
pass(education.includes('title="Activity Date Range"'), 'Educational new creation renders the premium shared range calendar');
pass(education.includes("patch({ startDateKey: dateKey(startDate), endDateKey: dateKey(endDate) });"), 'Educational new creation applies Start and End atomically');
pass(education.includes("onClose={() => setCreationRangeField('')}"), 'Educational creation calendar closes without mutating the draft');
pass(education.includes("onPress={() => setDatePicker('specific')}"), 'Educational Specific Dates picker remains unchanged');
pass(education.includes("onPress={() => setDatePicker('deadline_date')}"), 'Educational Booking Deadline date behavior remains unchanged');
pass(education.includes("onPress={() => setDatePicker('deadline_time')}"), 'Educational Booking Deadline time behavior remains unchanged');
pass(education.includes("onPress={() => setDatePicker('custom_start')}"), 'Educational custom session Start Time remains unchanged');
pass(education.includes("onPress={() => setDatePicker('custom_end')}"), 'Educational custom session End Time remains unchanged');
pass(education.includes("onPress={() => setDatePicker('start')}"), 'Published Educational Activity edit keeps its existing Start Date path');
pass(education.includes("onPress={() => setDatePicker('end')}"), 'Published Educational Activity edit keeps its existing End Date path');
pass(education.includes('saveEducationalActivityDraft') && education.includes('publishEducationalActivity') && education.includes('updatePublishedEducationalActivity'), 'Educational save/publish/update services remain connected');

pass(bookings.includes("import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';"), 'Bookings keeps the shared range calendar');
pass(bookings.includes('Apply Vacation Period'), 'Bookings vacation range workflow remains installed');
pass(requests.includes("import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';"), 'Requests keeps the shared range calendar');
pass(requests.includes('Apply Vacation') && requests.includes('Apply Days Off'), 'Requests Days Off and Vacation range workflows remain installed');

pass(sha('app/components/DutySyncDateRangeCalendar.tsx') === '2ce4c06fea6483189611f352df136b03fbb70585a8674bcd4819bd25cc208c20', 'Shared DutySyncDateRangeCalendar remains byte-for-byte unchanged');
pass(sha('app/dateRange/dateRangeCalendarCore.ts') === 'a31355f20dc54915a2e9dfbdfd04509978e9c407570a5b6b686f295833fd4964', 'Shared date-range calendar core remains byte-for-byte unchanged');

console.log(`\nFINAL RANGE SURFACES REGRESSION: PASS (${assertions} assertions)`);
