const fs = require('fs');
const path = require('path');

const root = process.cwd();
const screenPath = path.join(root, 'app', 'RequestDetailsScreen.tsx');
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

// Existing data contract and navigation are preserved.
check(has("const requestId = String(route?.params?.requestId || '').trim();"), 'request ID route contract is present');
check(has("const request = requestId ? (currentLinkedRequest || {}) : (route?.params?.request || {});"), 'inline and linked request route contracts remain compatible');
check(has("request.startDate || request.from"), 'startDate/from alias is preserved');
check(has("request.endDate || request.to || start"), 'endDate/to alias is preserved');
check(has('request.requestedStartDate'), 'requestedStartDate remains readable');
check(has('request.requestedEndDate'), 'requestedEndDate remains readable');
check(has('request.adjustedToOperationalWeek') || has("visual.kind === 'vacation'"), 'Vacation operational presentation remains scoped to Vacation');
check(has('request.totalDays || calculateDays(start, end)'), 'stored totalDays with calculated fallback is preserved');
check(has('request.periodLabel'), 'stored periodLabel is preferred when available');
check(has('getPeriodForDate(new Date(`${start}T00:00:00`)).label'), 'period calculation fallback remains available');
check(has('buildRequestTimeline(request)'), 'canonical request timeline builder remains in use');
check(has('goBackOrFallback(navigation, APP_HOME_FALLBACK)'), 'safe navigation fallback remains intact');
check(has('request.createdAt || request.submittedOn'), 'submitted timestamp aliases remain readable');
check(has('request.employeeName'), 'employee name remains displayed');
check(has('request.employeeId'), 'employee ID remains displayed');
check(has('request.notes'), 'request notes remain readable');
check(has('request.decisionBy'), 'decisionBy remains readable');
check(has('request.decisionDate'), 'decisionDate remains readable');
check(has('request.rejectionReason'), 'rejectionReason remains readable');

// This screen remains strictly read-only.
check(has("import { doc, getDoc } from 'firebase/firestore';"), 'Request Details performs one rules-authorized record lookup');
check(has("getDoc(doc(db, 'requests', requestId))"), 'Request Details reads only the exact linked request ID');
check(has("linkedRequest?.authUid === session.authUid"), 'Request Details isolates linked records by authenticated session');
check(!has('addDoc('), 'Request Details does not add documents');
check(!has('updateDoc('), 'Request Details does not update documents');
check(!has('deleteDoc('), 'Request Details does not delete documents');
check(!has('setDoc('), 'Request Details does not set documents');
check(!has('httpsCallable('), 'Request Details does not call Cloud Functions');
check(!has('finalizeSwapDecision('), 'Request Details does not alter swap decisions');
check(!has('Alert.alert('), 'Request Details does not introduce approval/rejection mutations');

// Premium detail experience.
check(has("import { LinearGradient } from 'expo-linear-gradient';"), 'premium native-safe gradient is used');
check(has('<RequestHero'), 'compact request hero is present');
check(has('<HeroGraphic'), 'custom request graphic is present');
check(has('heroOrbitOuter'), 'hero orbital graphic layer is present');
check(has('heroPaperFront'), 'layered request-card graphic is present');
check(has('heroGraphicNode'), 'hero confirmation graphic node is present');
check(has('<HeroDate label="FROM"'), 'From date is promoted in the hero');
check(has('<HeroDate label="TO"'), 'To date is promoted in the hero');
check(has('heroRangeBridge'), 'date exchange/range bridge is present');
check(has('<MetricTile icon="layers-outline" label="Period"'), 'Period snapshot tile is present');
check(has('<MetricTile icon="time-outline" label="Days"'), 'Days snapshot tile is present');
check(has('label="Submitted"'), 'Submitted snapshot tile is present');
check(has('Request Timeline'), 'request journey title is present');
check(has('timelineNodeHalo'), 'premium timeline nodes are present');
check(has('timelineLineDone'), 'timeline completion connector is present');
check(has("occurred ? 'Done' : active ? 'Current' : 'Next'"), 'timeline uses clear customer-facing states');

// Request-type identity and customer-facing terminology.
check(has("eyebrow: 'VACATION'"), 'Vacation visual identity is present');
check(has("title: 'Vacation'"), 'Vacation product label is polished');
check(has("eyebrow: 'DAYS OFF'"), 'Days Off visual identity is present');
check(has("title: 'Days Off'"), 'Days Off customer-facing casing is correct');
check(has("eyebrow: 'SHIFT SWAP'"), 'Shift Swap visual identity is present');
check(has("title: 'Shift Swap'"), 'Shift Swap product label is polished');
check(!has('Days OFF Request'), 'legacy Days OFF storage casing is not exposed on this screen');
check(!has('Complete request information'), 'old explanatory subtitle was removed');
check(!has('Request Type"'), 'old field-table label is removed');
check(!has('Notes / Reason'), 'old field-table notes label is removed');

// Vacation selected vs operational range presentation.
check(has("const showRangeComparison = visual.kind === 'vacation'"), 'range comparison is Vacation-only');
check(has('requestedStart !== start || requestedEnd !== end'), 'range comparison appears only when ranges differ');
check(has('Selected & Operational'), 'range comparison has concise polished heading');
check(has('label="Selected Range"'), 'selected range is visible when relevant');
check(has('label="Operational Range"'), 'operational range is visible when relevant');
check(has('formatRange(start, end)'), 'range formatting is centralized');
check(has('formatHumanDate(start)'), 'range display uses human date formatting');

// Decision presentation is conditional and read-only.
check(has('const hasDecision = !!decisionBy || !!request.decisionDate || !!rejectionReason;'), 'decision card appears only when decision data exists');
check(has('{hasDecision && ('), 'decision block is conditional');
check(has('<DecisionGlyph status={status} />'), 'decision state has a visual glyph');
check(has('label="By" value={decisionBy}'), 'decision maker is displayed');
check(has('label="Date" value={formatHumanDate(request.decisionDate)}'), 'decision date is displayed');
check(has('Reason'), 'rejection reason has a dedicated presentation');
check(has('colors.redSoft'), 'negative decision tone is preserved');
check(has('colors.sageSoft'), 'positive decision tone is preserved');

// Notes are compact and conditional instead of empty filler rows.
check(has('const notes = cleanText(request.notes);'), 'notes are normalized for presentation');
check(has('{!!notes && ('), 'notes card renders only when notes exist');
check(!has("request.notes || 'Not provided'"), 'empty notes filler is removed');
check(!has("request.decisionBy || 'Not available'"), 'empty decision filler is removed');
check(!has("request.rejectionReason || 'Not available'"), 'empty rejection filler is removed');

// Internal status values never need to leak as raw identifiers.
check(has("if (lower === 'pending_b') return 'Pending Employee Response';"), 'pending_b gets a customer-facing label');
check(has("lower === 'pending_operation' || lower === 'pending_supervisor' || lower === 'accepted_by_b'"), 'operation-pending internal aliases are mapped');
check(has("return 'Pending Operation Approval';"), 'operation pending label is customer-facing');
check(has("if (lower === 'rejected_by_b') return 'Rejected by Employee';"), 'rejected_by_b gets a customer-facing label');
check(has(".split('_')"), 'unknown underscore identifiers are humanized before display');
check(!has('pending_supervisor</Text>'), 'raw pending_supervisor is not hard-coded into visible JSX');

// Keep the screen compact and independent from unrelated request/swap flows.
check(count('<ScrollView') === 1, 'screen uses one primary scroll surface');
check(count('<LinearGradient') === 1, 'screen uses one focused hero gradient');
check(!has("navigation.navigate('NewRequest'"), 'detail screen does not alter creation navigation');
check(!has("navigation.navigate('SwapRequest'"), 'detail screen does not alter swap navigation');
check(count('useAppSession(') === 1 && has('linkedRequest?.authUid === session.authUid'), 'detail session is used only to isolate the linked record');
check(!has('canDecideRequests'), 'detail presentation does not duplicate decision permissions');

console.log(`PASS: Requests details experience regression smoke (${assertions} assertions).`);
