const fs = require('fs');
const path = require('path');

const root = process.cwd();
const screenPath = path.join(root, 'app', 'NewRequestScreen.tsx');
const source = fs.readFileSync(screenPath, 'utf8');

let assertions = 0;
function check(condition, message) {
  assertions += 1;
  if (!condition) {
    console.error(`FAIL ${assertions}: ${message}`);
    process.exit(1);
  }
}
function has(text) { return source.includes(text); }
function count(text) { return source.split(text).length - 1; }

// Production request contract and guarded write.
check(has("import { addDoc } from './viewAs/guardedFirestore';"), 'guarded Firestore addDoc remains in use');
check(has("addDoc(collection(db, 'requests'), {"), 'requests collection write is preserved');
check(has("requestType: requestLabel(requestType)"), 'requestType write is preserved');
check(has("type: requestType === 'days_off' ? 'Days OFF Request' : 'Vacation Request'"), 'stored type contract is preserved');
check(has("employeeId: user?.employeeId || ''"), 'employeeId write is preserved');
check(has("employeeName: user?.fullName || user?.name || ''"), 'employeeName write is preserved');
check(has("lineManagerId: String(user?.lineManagerId || '')"), 'lineManagerId write is preserved');
check(has('startDate: isoDate(startDate!)'), 'startDate write is preserved');
check(has('endDate: isoDate(endDate!)'), 'endDate write is preserved');
check(has('requestedStartDate: requestedStartDate ? isoDate(requestedStartDate) : isoDate(startDate!)'), 'requestedStartDate write is preserved');
check(has('requestedEndDate: requestedEndDate ? isoDate(requestedEndDate) : isoDate(endDate!)'), 'requestedEndDate write is preserved');
check(has("adjustedToOperationalWeek: requestType === 'vacation'"), 'vacation adjustment marker is preserved');
check(has('from: isoDate(startDate!)'), 'from alias is preserved');
check(has('to: isoDate(endDate!)'), 'to alias is preserved');
check(has('totalDays,'), 'totalDays write is preserved');
check(has('notes: notes.trim()'), 'notes write is preserved');
check(has("status: 'Pending'"), 'Pending status is preserved');
check(has('period: periodInfo?.period || null'), 'period write is preserved');
check(has('periodYear: periodInfo?.year || null'), 'periodYear write is preserved');
check(has('periodLabel: periodInfo?.label || null'), 'periodLabel write is preserved');
check(has('createdAt: now'), 'createdAt write is preserved');
check(has('updatedAt: now'), 'updatedAt write is preserved');
check(has("timeline: [makeTimelineEvent('submitted', 'Submitted', submittedBy)]"), 'submitted timeline event is preserved');

// Policy and validation behavior.
check(has("getDoc(doc(db, 'settings', 'requestPolicy'))"), 'settings/requestPolicy read is preserved');
check(has('policy?.periods?.[key] || policy?.periodSettings?.[key]'), 'periods and periodSettings aliases are preserved');
check(has('`P${periodInfo.period}_${periodInfo.year}`'), 'P{period}_{year} alias is preserved');
check(has('`${periodInfo.year}_P${periodInfo.period}`'), '{year}_P{period} alias is preserved');
check(has('`period${periodInfo.period}_${periodInfo.year}`'), 'period{period}_{year} alias is preserved');
check(has('`period${periodInfo.period}`'), 'period{period} alias is preserved');
check(has('periodInfo.label'), 'human period label alias is preserved');
check(has('activePeriodPolicy.daysOffManualClosed'), 'Days Off manual close precedence is preserved');
check(has('activePeriodPolicy.daysOffCloseDate'), 'Days Off close date is preserved');
check(has('activePeriodPolicy.vacationManualClosed'), 'Vacation manual close precedence is preserved');
check(has('activePeriodPolicy.vacationCloseDate'), 'Vacation close date is preserved');
check(has('activePeriodPolicy?.daysOffDurationLimit || activePeriodPolicy?.daysOffLimit || policy?.daysOffDurationLimit || policy?.daysOffLimit'), 'Days Off duration fallthrough is preserved');
check(has("checkPersonnelFileRequestAllowed(user, 'days_off')"), 'Days Off Personnel File gate is preserved');
check(has('if (!personnelAllowed.allowed)'), 'Personnel File rejection is preserved');
check(has('if (endDate < startDate)'), 'invalid date ordering check is preserved');
check(has('if (!enabled)'), 'closed request check is preserved');
check(has("requestType === 'days_off' && daysOffLimit > 0 && totalDays > daysOffLimit"), 'Days Off limit validation is preserved');

// Vacation operational-week rules.
check(has('function adjustVacationStartToSunday'), 'vacation Sunday start adjustment is preserved');
check(has('return day <= 2 ? addDays(d, -day) : addDays(d, 7 - day);'), 'vacation start adjustment formula is preserved');
check(has('function adjustVacationEndToThursday'), 'vacation Thursday end adjustment is preserved');
check(has('return day <= 2 ? addDays(d, -(day + 3)) : addDays(d, 4 - day);'), 'vacation end adjustment formula is preserved');
check(has('function endOfOperationalWeek'), 'operational week helper is preserved');
check(has('const operationalStart = adjustVacationStartToSunday(requestedStart);'), 'Vacation range start uses the existing Sunday operational adjustment');
check(has('const requestedOperationalEnd = adjustVacationEndToThursday(requestedEnd);'), 'Vacation range end uses the existing Thursday operational adjustment');
check(has('requestedOperationalEnd < operationalStart'), 'Vacation range preserves invalid adjusted-end protection');
check(has('endOfOperationalWeek(operationalStart)'), 'Vacation range preserves operational-week fallback');

// Demo and navigation safety.
check(has('isDemoUser(user)'), 'demo path remains supported');
check(has("type: 'create_request'"), 'demo create_request action is preserved');
check(has('useUnsavedChangesGuard(navigation, requestIsDirty)'), 'unsaved changes guard is preserved');
check(has('allowNextExit();'), 'successful submit still permits guarded exit');
check(has('goBackOrFallback(navigation, APP_HOME_FALLBACK)'), 'navigation fallback is preserved');
check(has('<DutySyncAdBanner placement="requestForm" />'), 'requestForm ad placement is preserved');

// Premium creation experience.
check(has("import { LinearGradient } from 'expo-linear-gradient';"), 'native-safe gradient is used');
check(has('<RequestCreationHero'), 'compact request hero is present');
check(has('<RequestTypeArt vacation={vacation} />'), 'request-specific graphic art is present');
check(has('<StageChip label="Dates"'), 'Dates stage is present');
check(has('<StageChip label="Review"'), 'Review stage is present');
check(has('<DateTile'), 'compact date tiles are present');
check(has("import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';"), 'shared DutySync range calendar is used');
check(has('<DutySyncDateRangeCalendar'), 'one-calendar range selection is present');
check(has("const [activeRangeField, setActiveRangeField] = useState<'start' | 'end' | null>(null);"), 'single active range calendar state is present');
check(has("onPress={() => setActiveRangeField('start')}"), 'From opens the shared range calendar at start');
check(has("onPress={() => setActiveRangeField('end')}"), 'To opens the shared range calendar at end');
check(has('onApplyRange={(fromDate, toDate) => {'), 'range calendar applies From and To atomically');
check(has('applyRequestedRange(fromDate, toDate);'), 'request dates use the shared atomic range handler');
check(!has("./components/SemanticDateTimePicker"), 'request range no longer imports the native semantic date picker');
check(!has('<DateTimePicker'), 'request range no longer mounts native DateTimePicker views');
check(has('<OperationalRangeStrip'), 'Vacation operational range strip is present');
check(has('<ReviewRequestPanel'), 'review experience is present');
check(has('Review Request'), 'review CTA is present');
check(has('Submit Request'), 'submit CTA remains present');
check(has("function displayRequestLabel(type: string) { return type === 'days_off' ? 'Days Off Request'"), 'customer-facing Days Off casing is correct');
check(has("function displayRequestType(type: string) { return type === 'days_off' ? 'Days Off'"), 'customer-facing Days Off product label is correct');
check(has("function requestLabel(type: string) { return type === 'days_off' ? 'Days OFF Request'"), 'legacy stored Days OFF label remains unchanged');
check(has('selectedStart = requestedStartDate || startDate'), 'selected range presentation preserves requested dates');
check(has('vacationRangeAdjusted'), 'selected versus operational range detection is present');
check(has('OPERATIONAL RANGE'), 'operational range uses polished visible label');
check(has('SUN'), 'operational week visual is present');
check(has('Notes'), 'notes field remains available');
check(has('Optional'), 'notes remain optional');

// Review is UI-only: one production request write site and no unrelated writes.
check(count("addDoc(collection(db, 'requests'), {") === 1, 'there is exactly one production request write site');
check(!has("collection(db, 'swaps')"), 'creation screen does not write swaps');
check(!has('updateDoc('), 'creation screen does not introduce update writes');
check(!has('deleteDoc('), 'creation screen does not introduce delete writes');
check(!has('httpsCallable('), 'creation screen does not introduce callable side effects');

console.log(`PASS: Requests creation experience regression smoke (${assertions} assertions).`);
