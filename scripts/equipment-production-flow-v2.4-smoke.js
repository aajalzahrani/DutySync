const fs = require('fs');
const path = require('path');

function read(relativePath) {
  return fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');
}

function assert(condition, message) {
  if (!condition) throw new Error(`Equipment production-flow smoke failed: ${message}`);
}

function occurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

const screen = read('app/RespiratoryEquipmentScreen.tsx');
const admin = read('app/RespiratoryEquipmentAdminScreen.tsx');
const service = read('app/respiratoryEquipmentService.ts');
const scanner = read('app/components/EquipmentPlateScannerModal.tsx');
const visuals = read('app/components/OperationalPremiumVisuals.tsx');
const home = read('app/HomeScreen.tsx');

// Device identity handoff: loaded rows must not be converted back into user-facing identifiers.
assert(screen.includes('void openLoadedDevice(canonicalItem, { syncIdentifier: true })'), 'Readiness row opens the already-loaded device with canonical Device Type display name');
assert(screen.includes('readinessDetail?.row.deviceTypeName || item.deviceTypeName'), 'Readiness device handoff uses canonical lookup label with device fallback');
assert(service.includes('canonicalNameById.get(row.deviceTypeId)'), 'Readiness card name resolves canonically by deviceTypeId');
assert(screen.includes('void openLoadedDevice(row, { syncIdentifier: true })'), 'Search row opens the already-loaded device directly');
assert(!screen.includes('loadDevice(getRespiratoryDocumentId('), 'documentId is never passed into the universal identifier lookup');
assert(screen.includes('getRespiratoryDeviceByDocumentId(documentId)'), 'post-save refresh uses direct document identity');
assert(service.includes('export async function getRespiratoryDeviceByDocumentId'), 'direct document identity reader exists');

// Search pagination and stale-state handling.
assert(service.includes('export async function loadMoreRespiratoryDevices'), 'search pagination function exists');
assert(service.includes('startAfter(cursor)'), 'search pagination advances from a Firestore cursor');
assert(screen.includes('const searchIsCurrent = !!searchedQuery && searchedQuery === currentSearchKey;'), 'results are bound to the query that produced them');
assert(screen.includes("setSearchError(error?.message || 'Could not search equipment.');"), 'search failure has an explicit error state');
assert(screen.includes('normalized !== searchedQuery'), 'load-more cannot append into a different search query');
assert(screen.includes('const requestId = searchRequestRef.current;'), 'search page captures the producing request generation');
assert(screen.includes('if (requestId !== searchRequestRef.current) return;'), 'stale search page responses are ignored');
assert(screen.includes('searchPageLockedRef.current'), 'search pagination has a synchronous double-tap lock');

// Readiness sheet semantics and modal race cleanup.
assert(screen.includes('setReadinessDevicesError('), 'readiness device load has an explicit error state');
assert(screen.includes('!readinessDevicesError && readinessDevices.length === 0'), 'readiness empty state is distinct from failure');
assert(!screen.includes('false && !!readinessDetail'), 'dead readiness detail implementation is removed');
assert(screen.includes('const readinessSheetRequestRef = useRef(0);'), 'readiness sheet has a request generation guard');
assert(screen.includes('const sameBucket = readinessDetail?.row.deviceTypeId === row.deviceTypeId && readinessDetail?.group === group;'), 'same readiness bucket cannot launch duplicate initial loads');
assert(screen.includes('readinessSheetRequestRef.current += 1;'), 'closing/unmounting invalidates pending readiness work');
assert(screen.includes('if (requestId !== readinessSheetRequestRef.current) return;'), 'stale readiness responses are ignored');
assert(screen.includes('readinessPageLockedRef.current'), 'readiness pagination has a synchronous double-tap lock');

// Entry performance: lookups are lazy and lookup failures/history failures remain explicit.
assert(screen.includes("if (mode === 'update' && lookupsState === 'idle') void loadEquipmentLookups();"), 'equipment lookups are lazy-loaded for Update mode');
assert(screen.includes("setLookupsState('error')"), 'lookup failure has an explicit error state');
assert(screen.includes("setLogsError(error?.message || 'Could not load recent history.');"), 'history failure is isolated from device identity');

// View As, navigation, and mutation safety.
assert(screen.includes('const canMutate = canUpdate && !session.isViewAsActive;'), 'operational mutations are disabled during View As');
assert(admin.includes('const canMutate = allowed && !session.isViewAsActive;'), 'admin mutations are disabled during View As');
assert(admin.includes("navigation.addListener('beforeRemove'"), 'dirty Device Master form protects swipe/back navigation');
assert(admin.includes("Alert.alert('Discard changes?'"), 'dirty form exit requires an explicit decision');
assert(screen.includes('saveLockedRef.current'), 'operational Save has a synchronous mutation lock');
assert(screen.includes('if (!device || saving || saveLockedRef.current || !canMutate) return;'), 'operational Save rejects a duplicate invocation before React state updates');
assert(screen.includes('reportPageLockedRef.current'), 'report pagination has a synchronous double-tap lock');
assert(admin.includes('const mutationLockedRef = useRef(false);'), 'admin mutations share a synchronous lock');
assert(occurrences(admin, 'mutationLockedRef.current = true;') >= 4, 'admin Save/Import/Retire/Deactivate paths acquire the mutation lock');
assert(occurrences(admin, 'mutationLockedRef.current = false;') >= 5, 'admin mutation locks are released on completion/unmount');

// OCR/scanner boundaries and modal cleanup.
assert(scanner.includes('TextRecognition.recognize(picture.uri)'), 'OCR remains local to the captured image');
assert(scanner.includes('if (confirming) return;'), 'OCR confirm is protected from double taps');
assert(scanner.includes('Verify before search. Nothing is saved automatically.'), 'OCR review remains explicit before search');
assert(!scanner.includes('firebase') && !scanner.includes('upload'), 'OCR scanner has no Firebase/upload path');
assert(screen.includes('onRequestClose={closeScanner}'), 'operational scanner uses centralized close cleanup');
assert(admin.includes('onRequestClose={closeScanner}'), 'admin scanner uses centralized close cleanup');
assert(!admin.includes('changeLookupInput(row, value.serialNumber);'), 'admin OCR does not schedule a second lookup before immediate confirmation lookup');
assert(admin.includes('lookupTimersRef.current[row] = null;'), 'admin OCR cancels pending debounced lookup work');

// Premium production presentation without decorative Equipment reads.
assert(home.includes('value="Find & scan"') && home.includes('subtitle="Status & location"'), 'Home Equipment copy follows Find/Scan/Act hierarchy');
assert(visuals.includes('Find, scan and act.'), 'Equipment hero uses compact production copy');
assert(!home.includes("collection(db, 'respiratoryDevices'"), 'Home does not add decorative Equipment Firestore reads');

console.log(JSON.stringify({
  accepted: true,
  deviceIdentity: 7,
  searchPaginationAndState: 8,
  readinessStatesAndRaces: 8,
  performanceAndErrors: 3,
  viewAsNavigationAndMutations: 10,
  ocrScannerAndModalCleanup: 8,
  presentationBoundary: 3,
  totalCases: 47,
}, null, 2));
