import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

const events = read('app/EventsScreen.tsx');
const card = read('app/events/components/EventCard.tsx');
const android = read('app/events/components/EventDetailsModal.tsx');
const ios = read('app/events/components/IosEventDetailsScreen.tsx');
const shared = read('app/events/components/EventDetailExperience.tsx');
const impact = read('app/events/eventImpactPresentation.ts');
const dashboard = read('app/OperationsDashboardScreen.tsx');
const validation = read('app/events/eventValidation.ts');
const eventTypes = read('app/events/eventTypes.ts');
const tokens = read('app/events/eventExperienceTokens.ts');
const eventTokens = read('app/events/eventExperienceTokens.ts');
const requestTokens = read('app/requests/requestExperienceTokens.ts');
const filters = read('app/events/components/EventsFilterModal.tsx');

assert.match(events, /<EventWorkspaceHero/);
assert.match(events, /<Text style=\{s\.heroTitle\}>\{focus\.title\}<\/Text>/);
assert.match(events, /title: 'Your actions', detail: 'Review what needs you now'/);
assert.match(events, /title: 'Under review', detail: 'Follow decisions in this period'/);
assert.doesNotMatch(events, /OPERATIONS CONTROL|Operational changes, approvals & staff coverage/);
assert.doesNotMatch(events, /heroMetrics|HeroMetric/);
assert.match(events, /label: 'Live'/);
assert.match(events, /Your actions/);
assert.doesNotMatch(events, /Impact Preview|eventImpactPreviewForType|ImpactPreviewRow|impactPreviewCard/);
assert.match(events, /: 'SHIFT EVENT'/);
assert.match(events, /: 'REVIEW'/);
assert.doesNotMatch(events, /GUIDED ENTRY|SAFE AMENDMENT|Atomic conflict check|Clear inputs\. Simple review\. No hidden steps\./);
assert.doesNotMatch(events, /Direct Apply|directApplyBanner|directApplyTitle|directApplyText/);
assert.match(events, /accessibilityLabel="Decrease duration"/);
assert.match(events, /accessibilityLabel="Increase duration"/);
assert.doesNotMatch(events, /<SemanticTextInput[\s\S]{0,300}value=\{durationDays\}/);
assert.match(events, /\{eventType !== 'code_change' && \([\s\S]{0,160}<Text style=\{s\.inputLabel\}>Duration<\/Text>/);
assert.match(events, /eventType === 'code_change' \? \([\s\S]{0,120}<FieldRow label="Date"/);
assert.match(events, /const effectiveDurationDays = eventType === 'code_change' \? 1/);
assert.match(events, /Current assignment/);
assert.match(events, /currentAssignment\?\.code \|\| 'Schedule unavailable'/);
assert.match(events, /ShiftCodeSelectionButton label="New assignment"/);
assert.match(events, /Available \{shift === 'night' \? 'Night' : 'Day'\} Codes/);
assert.doesNotMatch(events, /<TextInput[\s\S]{0,350}value=\{newShiftCode\}/);
assert.match(events, /Code Change is only available when the employee is working on the selected date/);

assert.match(events, /function defaultEventSectionForRole\(role: string\): EventSection/);
assert.match(events, /role === 'owner' \|\| role === 'operation' \? 'pending' : role === 'line_manager' \? 'review' : 'events'/);
assert.match(events, /\{ key: 'events', label: 'Live' \}/);
assert.match(events, /\{ key: 'review', label: 'Under Review' \}/);
assert.match(events, /You are all caught up/);
assert.match(events, /Reason <Text style=\{s\.optionalLabel\}>\(optional\)<\/Text>/);
assert.doesNotMatch(validation, /Add a short reason before saving|REASON_REQUIRED_EVENT_TYPES/);
assert.doesNotMatch(eventTypes, /REASON_REQUIRED_EVENT_TYPES/);
assert.match(dashboard, /Reason \(optional\)/);
assert.match(dashboard, /placeholder="Add context if helpful"/);
assert.doesNotMatch(dashboard, /Reason required|Enter a reason for this code change/);

assert.match(card, /eventWorkflowStatusLabelForEvent/);
assert.match(card, /Waiting for review/);
assert.match(card, /text: nextStep, kind: 'action'/);
assert.doesNotMatch(card, /Active operational event/);
assert.match(card, /originalShiftCode \|\| 'Current'/);
assert.match(events, /<EventCard[\s\S]{0,120}inTimeline/);
assert.match(card, /\(!inTimeline \|\| item\.startDate !== endDate\) && <Meta icon="calendar-outline"/);
assert.match(card, /\{!inTimeline && <Meta[\s\S]{0,220}text=\{item\.shift/);

for (const source of [android, ios]) {
  assert.match(source, /EventDetailHero/);
  assert.match(source, /EventWorkflowJourney/);
  assert.match(source, /EventDetailSections/);
}

assert.doesNotMatch(shared, /Operational Impact|eventImpactPreviewForType|ImpactRow/);
assert.match(impact, /New code replaces the scheduled code in Home and Calendar/);
assert.match(impact, /Coverage counts stay unchanged; the Event remains tracked/);
assert.match(impact, /Official Schedule Export annotates the shift as Early Leave/);
assert.doesNotMatch(shared, /Tracked in Shift Event history/);
assert.match(shared, /Applied · Schedule Pending|eventWorkflowStatusLabelForEvent/);
assert.doesNotMatch(shared, /firebase|firestore|addDoc|setDoc|updateDoc|runTransaction/);
assert.match(shared, /useWindowDimensions/);
assert.doesNotMatch(android, /Atomic update/);
assert.doesNotMatch(ios, /Atomic update/);

assert.match(ios, /keyboardDismissMode="on-drag"/);
assert.match(ios, /keyboardShouldPersistTaps="handled"/);
assert.match(ios, /testID="ios-event-action-approve"/);
assert.match(android, /testID="event-action-approve"/);
assert.match(android, /const succeeded = action === 'approve'[\s\S]*if \(succeeded\) onClose\(\);/);
assert.match(ios, /const succeeded = action === 'follow_up'[\s\S]*runEventDetailsRouteFollowUp\(eventId\)[\s\S]*runEventDetailsRouteDecision\(eventId, action\)[\s\S]*if \(succeeded\) goBackOrFallback\(navigation, EVENTS_FALLBACK\);/);
assert.match(ios, /Complete follow-up/);
assert.match(android, /Complete follow-up/);
assert.match(shared, /Follow-up ready/);
assert.match(shared, /lastAutomatedByName \|\| 'DutySync'/);


for (const value of ['#5F6B7C', '#B9443A', '#2B7655', '#8F5A00']) {
  assert.match(eventTokens, new RegExp(value));
  assert.match(requestTokens, new RegExp(value));
}
assert.match(events, /segmentedTabText: \{[^}]*fontSize: 13\.5/);
assert.match(card, /card: \{[^}]*borderRadius: 18/);
assert.match(card, /title: \{[^}]*fontSize: 15\.5/);
assert.match(card, /subtitle: \{[^}]*fontSize: 13/);
assert.match(card, /metaText: \{[^}]*fontSize: 11\.5/);
assert.match(card, /eventShiftIdentityColors\.day\.background/);
assert.match(card, /eventShiftIdentityColors\.night\.background/);
assert.match(shared, /sectionTitle: \{[^}]*fontSize: 15\.5/);
assert.match(tokens, /eventShiftIdentityColors/);
assert.match(tokens, /day:[\s\S]*background: '#FFF7E4'[\s\S]*activeBackground: '#FFF0C8'/);
assert.match(tokens, /night:[\s\S]*background: '#F3F0FF'[\s\S]*activeBackground: '#EAE5FF'/);
assert.match(shared, /heroMetaDay:[\s\S]*245,166,35/);
assert.match(shared, /heroMetaNight:[\s\S]*102,81,199/);
assert.match(events, /section === 'pending' \? \([\s\S]*All actionable dates/);
assert.match(events, /Service date ·/);
assert.match(filters, /EVENT_FILTER_AREA_OPTIONS/);
assert.match(filters, /label="Day" icon="sunny-outline" tone="day"/);
assert.match(filters, /label="Night" icon="moon-outline" tone="night"/);
assert.match(eventTypes, /EVENT_FILTER_AREA_OPTIONS[\s\S]*cctt_bronch/);
assert.match(events, /OperationalSlotHeader/);
assert.match(events, /timelineCurrentChip/);
assert.match(events, /heroOrbLargeNight/);
assert.match(events, /shiftTone="day"/);
assert.match(events, /shiftTone="night"/);
assert.match(events, /Start service date/);
assert.match(events, /initialOperationalContextRef\.current\.serviceDate/);
assert.match(events, /initialOperationalContextRef\.current\.shift/);
assert.match(events, /section !== 'history' && relation === 'earlier'/);
assert.match(card, /!== 'code_change' && <Meta icon="time-outline"/);
assert.match(shared, /!== 'code_change' && <HeroMeta icon="time-outline"/);

console.log('Events premium UI smoke: PASS');
