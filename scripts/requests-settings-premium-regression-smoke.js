'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const rel = 'app/RequestSettingsScreen.tsx';
const source = fs.readFileSync(path.join(root, rel), 'utf8');

let checks = 0;
function check(condition, label) {
  assert.ok(condition, label);
  checks += 1;
}
function has(text, label) { check(source.includes(text), label); }
function lacks(text, label) { check(!source.includes(text), label); }
function count(text) { return source.split(text).length - 1; }

check(source.length > 10000, 'RequestSettingsScreen is present and substantial');

// Permission / identity contract.
has("const role = normalizeRole(user?.role);", 'role normalization remains');
has("const canManage = role === 'owner' || role === 'operation';", 'only Owner and Operation can manage settings');
has("Alert.alert('Not allowed', 'Only Owner and Operation can update request settings.')", 'unauthorized save alert remains');
has('disabled={!canManage}', 'read-only behavior remains wired');
has('Only Owner and Operation can update these settings.', 'read-only permission message remains');

// Request policy read/write contract.
has("getDoc(doc(db, 'settings', 'requestPolicy'))", 'settings/requestPolicy read remains');
has("setDoc(doc(db, 'settings', 'requestPolicy'), {", 'settings/requestPolicy write remains');
has("import { setDoc } from './viewAs/guardedFirestore';", 'guarded setDoc remains in use');
has('}, { merge: true });', 'requestPolicy write remains merge:true');
check(count("setDoc(doc(db, 'settings', 'requestPolicy'), {") === 1, 'there is exactly one requestPolicy write site');
lacks('updateDoc(', 'no direct updateDoc write was introduced');
lacks('addDoc(', 'no addDoc write was introduced');
lacks('deleteDoc(', 'no deleteDoc write was introduced');
lacks('httpsCallable(', 'no callable side effect was introduced');

// Five-alias compatibility contract.
has('`P${period}_${year}`', 'P{period}_{year} alias remains');
has('`${year}_P${period}`', '{year}_P{period} alias remains');
has('`period${period}_${year}`', 'period{period}_{year} alias remains');
has('`period${period}`', 'period{period} alias remains');
has('label,', 'human period label alias remains');
has('for (const key of periodKeys(period, year)) aliases[key] = periodPolicy;', 'all aliases still receive identical period policy');
has('const sources = [policy?.periods, policy?.periodSettings].filter(Boolean);', 'both legacy period maps remain readable');
has('periods: aliases,', 'periods aliases remain writable');
has('periodSettings: aliases,', 'periodSettings aliases remain writable');
has('periods: { ...(prev?.periods || {}), ...aliases },', 'local periods state merge remains');
has('periodSettings: { ...(prev?.periodSettings || {}), ...aliases },', 'local periodSettings state merge remains');

// Stored field contract.
has('vacationManualClosed,', 'vacationManualClosed is persisted');
has('vacationCloseDate: cleanVacationDate,', 'vacationCloseDate is persisted');
has('vacationRequestsEnabled: vacationOpen,', 'vacationRequestsEnabled is persisted');
has('vacationEnabled: vacationOpen,', 'vacationEnabled legacy alias is persisted');
has('daysOffManualClosed,', 'daysOffManualClosed is persisted');
has('daysOffCloseDate: cleanDaysOffDate,', 'daysOffCloseDate is persisted');
has('daysOffRequestsEnabled: daysOffOpen,', 'daysOffRequestsEnabled is persisted');
has('daysOffEnabled: daysOffOpen,', 'daysOffEnabled legacy alias is persisted');
has('daysOffDurationLimit: cleanLimit,', 'daysOffDurationLimit is persisted');
has('daysOffLimit: cleanLimit,', 'daysOffLimit legacy alias is persisted');
has('periodStartDate: toIsoDate(selectedInfo.startDate),', 'periodStartDate remains persisted');
has('periodEndDate: toIsoDate(selectedInfo.endDate),', 'periodEndDate remains persisted');
has('updatedAt: serverTimestamp(),', 'server timestamp remains used');
has('updatedBy,', 'updatedBy remains persisted');

// Open/closed precedence.
has('if (manualClosed) return false;', 'manual close has first precedence');
has('if (closeDate && isDateReached(closeDate)) return false;', 'reached close date closes requests');
has('return legacyEnabled !== false;', 'legacy enablement remains final fallback');
has('const vacationOpen = requestIsOpen(vacationManualClosed, cleanVacationDate);', 'Vacation effective state uses canonical precedence');
has('const daysOffOpen = requestIsOpen(daysOffManualClosed, cleanDaysOffDate);', 'Days Off effective state uses canonical precedence');
has('p.vacationRequestsEnabled ?? p.vacationEnabled ?? policy?.defaultVacationRequestsEnabled ?? true', 'Vacation legacy/default fallback remains');
has('p.daysOffRequestsEnabled ?? p.daysOffEnabled ?? policy?.defaultDaysOffRequestsEnabled ?? true', 'Days Off legacy/default fallback remains');
has('p.daysOffDurationLimit ?? p.daysOffLimit ?? policy?.daysOffDurationLimit ?? 2', 'Days Off duration fallback remains');

// Period engine / selection.
has('const currentPeriod = getCurrentPeriod();', 'current period source remains');
has('getPeriodsForYear(yearNumber)', 'period list still comes from canonical calculator');
has('periods.find((p) => p.period === selectedPeriod)', 'selected period still resolves from canonical list');
has('fmtPeriodDate(selectedInfo.startDate)', 'period start display remains canonical');
has('fmtPeriodDate(selectedInfo.endDate)', 'period end display remains canonical');
has('setSelectedYear(String(y))', 'year selection remains interactive');
has('setSelectedPeriod(p.period)', 'period selection remains interactive');

// Dirty-state and navigation safety.
has('const persistedValues = JSON.stringify([', 'persisted values snapshot remains');
has('const draftValues = JSON.stringify([', 'draft values snapshot remains');
has('const hasUnsavedChanges = !loading && canManage && persistedValues !== draftValues;', 'dirty-state comparison remains');
has('useUnsavedChangesGuard(navigation, hasUnsavedChanges);', 'unsaved changes guard remains');
has('goBackOrFallback(navigation, APP_HOME_FALLBACK)', 'safe navigation fallback remains');

// Semantic date picker.
has("import DateTimePicker from './components/SemanticDateTimePicker';", 'semantic date picker remains');
has('mode="date"', 'date picker remains date mode');
has('display="calendar"', 'calendar date display remains');
has("if (target === 'vacation') setVacationCloseDate(iso);", 'Vacation picker target remains');
has('else setDaysOffCloseDate(iso);', 'Days Off picker target remains');

// Premium UX identity and polished customer-facing copy.
has("import { LinearGradient } from 'expo-linear-gradient';", 'premium gradient capability is present');
has('<SettingsHero', 'compact settings hero is present');
has('REQUEST CONTROL', 'settings hero has product identity');
has('Period policy & request windows', 'settings hero purpose is concise');
has('POLICY PERIOD', 'period workspace is present');
has('Choose a Period', 'period selection heading is present');
has('REQUEST WINDOWS', 'request windows section is present');
has('Period Controls', 'period controls section is present');
has('EFFECTIVE POLICY', 'effective policy preview is present');
has('What Staff Can Request', 'effective policy preview has customer-facing title');
has('Vacation', 'Vacation visible product name remains');
has('Days Off', 'Days Off visible product name uses polished casing');
lacks('Days OFF Requests', 'legacy Days OFF capitalization is not exposed in settings UI');
lacks('Days OFF Duration Limit', 'legacy Days OFF duration label is not exposed in settings UI');
has('Maximum Days', 'Days Off duration control is concise');
has('Manual Close', 'manual close control remains visible');
has('Close Date', 'close-date control remains visible');
has('Unsaved', 'unsaved state indicator is present');
has('Saved', 'saved state indicator is present');
has('No unsaved changes', 'save state feedback is present');

// Compact graphics / status system.
has('<SettingsHeroVisual', 'hero graphic is present');
has('heroControlSheet', 'control-sheet hero graphic is present');
has('heroGearNode', 'settings control node graphic is present');
has('vacationSun', 'Vacation artwork is present');
has('vacationPlane', 'Vacation plane artwork is present');
has('daysOffMoon', 'Days Off artwork is present');
has('daysOffLeaf', 'Days Off leaf artwork is present');
has('<StatePill open={isOpen} />', 'policy cards expose effective state');
has('<OutcomeRow', 'effective policy rows are present');

// Typography/readability contract established for Requests.
const fontSizes = [...source.matchAll(/fontSize:\s*([0-9]+(?:\.[0-9]+)?)/g)].map((m) => Number(m[1]));
check(fontSizes.length >= 20, 'settings screen defines a substantial typography scale');
check(fontSizes.every((n) => n >= 10), 'no explicit Request Settings font is below 10pt');
check(fontSizes.some((n) => n >= 28), 'hero hierarchy remains visually strong');
check(fontSizes.some((n) => n >= 14 && n <= 15), 'functional copy uses readable mid-size typography');

console.log(`PASS: Request Settings premium UX regression smoke (${checks} assertions).`);
