import fs from 'node:fs';
import path from 'node:path';

import {
  discoverIosAuditSurface,
  projectRoot,
  type ScreenItem,
  type SourceItem,
  writeCsv,
} from './ios-audit-discovery';

const outputRoot = path.join(projectRoot, 'docs', 'audits', 'ios');
const evidenceRoot = path.join(outputRoot, 'evidence');
const discovery = discoverIosAuditSurface();

const blockedEvidence = [
  'Environment: Windows 11; Xcode, xcrun, simctl, and iOS Simulator are unavailable.',
  'Static source and configuration were inventoried.',
  'Execute the matching physical-device acceptance test on the registered iPhone.',
  'Expected: the documented visual and functional result.',
  'Evidence still required: sanitized device result and evidence reference.',
  'Runtime PASS cannot be assigned without physical-iPhone evidence.',
].join(' ');

const sourceCache = new Map<string, string>();
function sourceText(sourceFile: string): string {
  const cached = sourceCache.get(sourceFile);
  if (cached !== undefined) return cached;
  const absolute = path.join(projectRoot, sourceFile);
  const value = fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : '';
  sourceCache.set(sourceFile, value);
  return value;
}

function toPosix(value: string): string {
  return value.replace(/\\/g, '/');
}

function slug(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function humanize(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanMarkdown(value: string): string {
  return String(value || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function attr(item: SourceItem, name: string, fallback = ''): string {
  return item.attributes[name] ?? fallback;
}

function inferredRoles(sourceFile: string, routeName = ''): string {
  if (['Login', 'ActivateAccount', 'ResetPassword', 'RequestAccess'].includes(routeName)) {
    return 'Logged-out or unactivated account';
  }
  const roles = Array.from(
    new Set(
      Array.from(
        sourceText(sourceFile).matchAll(/['"`](owner|operation|line_manager|supervisor|employee|orientee|trainer|speaker)['"`]/g),
        (match) => match[1],
      ),
    ),
  );
  return roles.length ? roles.join('|') : 'Authenticated role allowed by the parent entry point';
}

function resolveModule(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(projectRoot, path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    path.join(base, 'index.tsx'),
    path.join(base, 'index.ts'),
    path.join(base, 'index.jsx'),
    path.join(base, 'index.js'),
  ];
  const resolved = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  return resolved ? toPosix(path.relative(projectRoot, resolved)) : null;
}

function reachableSourceFiles(): Set<string> {
  const reachable = new Set<string>();
  const queue = ['App.tsx'];
  while (queue.length) {
    const sourceFile = queue.shift()!;
    if (reachable.has(sourceFile)) continue;
    reachable.add(sourceFile);
    const text = sourceText(sourceFile);
    const imports = Array.from(
      text.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g),
      (match) => match[1],
    );
    for (const specifier of imports) {
      const resolved = resolveModule(sourceFile, specifier);
      if (resolved && !reachable.has(resolved)) queue.push(resolved);
    }
  }
  return reachable;
}

const reachableFiles = reachableSourceFiles();
const registeredScreens = discovery.screens.filter((screen) => screen.registered);
const routeBySource = new Map<string, ScreenItem[]>();
for (const screen of registeredScreens) {
  const current = routeBySource.get(screen.sourceFile) || [];
  current.push(screen);
  routeBySource.set(screen.sourceFile, current);
}

function reachability(sourceFile: string, registered = false): string {
  if (registered) return 'registered_route';
  if (reachableFiles.has(sourceFile)) return 'reachable_nested_or_shared';
  return 'source_only_or_unreachable';
}

function parentRouteFor(sourceFile: string, fallback: string): string {
  const routes = routeBySource.get(sourceFile) || [];
  return routes.map((item) => item.routeName).filter(Boolean).join('|') || fallback;
}

function applicableScreenStates(sourceFile: string): string {
  const text = sourceText(sourceFile);
  const states = ['initial', 'success'];
  if (/ActivityIndicator|loading/i.test(text)) states.push('loading');
  if (/Empty|No [A-Za-z]/.test(text)) states.push('empty');
  if (/error|failed|unavailable/i.test(text)) states.push('error', 'retry');
  if (/RefreshControl|refresh/i.test(text)) states.push('refreshing');
  if (/TextInput|Picker|Switch/.test(text)) states.push('editing', 'submitting', 'submit failure');
  if (/AppState/.test(text)) states.push('background/resume');
  return Array.from(new Set(states)).join('|');
}

function applicableModalStates(item: SourceItem): string {
  const states = ['open', 'dismiss'];
  if (item.tag === 'Alert.alert') states.push('confirm', 'cancel');
  if (/delete|remove|reject|cancel|end session|logout/i.test(item.canonicalName)) states.push('destructive confirmation');
  if (sourceText(item.sourceFile).includes('KeyboardAvoidingView')) states.push('keyboard visible');
  if (/loading|saving|submitting/i.test(item.snippet)) states.push('submitting');
  return Array.from(new Set(states)).join('|');
}

function applicableFieldStates(item: SourceItem): string {
  if (item.tag === 'DateTimePicker') return 'open|cancel|confirm|minimum/maximum boundary';
  if (item.tag === 'Switch') return 'on|off|disabled';
  if (/search/i.test(item.canonicalName)) return 'empty query|matching results|no results|large results|keyboard visible';
  if (/Picker|Select|Selector/.test(item.tag)) return 'closed|open|selected|cancelled|long option';
  return 'empty|focused|valid|invalid|keyboard visible|disabled/read-only';
}

function applicableActionStates(item: SourceItem): string {
  const states = ['enabled'];
  if (attr(item, 'disabled')) states.push('disabled');
  if (/loading|saving|submitting|busy/i.test(item.snippet)) states.push('submitting');
  if (/delete|remove|reject|cancel|logout|end session/i.test(item.canonicalName)) states.push('confirmation');
  return states.join('|');
}

function capabilityStates(capability: string): string {
  const states: Record<string, string> = {
    'push-notifications': 'not determined|allowed|denied|Settings recovery|foreground|background|terminated tap',
    'camera-qr': 'not determined|allowed|denied|revoked|Settings recovery|valid scan|invalid scan|network failure',
    'document-picker': 'open|select|cancel|invalid file|large file',
    'image-picker': 'open|select|cancel|permission denied',
    'share-sheet': 'open|share|cancel|destination unavailable',
    'print-pdf': 'generate|preview|share|failure',
    'mail-composer': 'available|unavailable|send|cancel',
    'external-link': 'valid target|invalid target|target unavailable|cancel',
    'app-lifecycle': 'foreground|background|resume|session expired',
    'ota-updates': 'no update|update available|offline|failure|reload',
  };
  return states[capability] || 'available|unavailable|success|failure';
}

function staticAccessibility(item: SourceItem): string {
  if (attr(item, 'accessible') === 'false') return 'Intentionally excluded from the accessibility tree';
  if (attr(item, 'accessibilityLabel')) return `Explicit label: ${attr(item, 'accessibilityLabel')}`;
  if (item.visibleLabel !== 'No explicit visible label') return `Visible name candidate: ${item.visibleLabel}`;
  return 'No explicit name; physical VoiceOver verification required';
}

function modalKind(item: SourceItem): string {
  if (item.tag === 'Alert.alert') return 'native_alert_call_site';
  if (item.tag === 'DateTimePicker') return 'native_date_time_picker_occurrence';
  return 'custom_modal_dialog_sheet_or_overlay';
}

function itemTrigger(item: SourceItem): string {
  if (item.tag === 'Alert.alert') return `Call ${item.evidence}`;
  if (item.handlerName) return item.handlerName;
  if (attr(item, 'visible')) return `visible=${attr(item, 'visible')}`;
  return `${item.canonicalName} at ${item.evidence}`;
}

function testDescription(kind: string, name: string, parent: string): string {
  if (kind === 'screen') return `Open ${name} through its production entry path and verify every applicable state on iPhone.`;
  if (kind === 'modal') return `Open ${name} from ${parent}, verify presentation, focus, scrolling, safe-area spacing, and every dismissal path.`;
  if (kind === 'field') return `Operate ${name} in ${parent}, verify input or selection behavior, validation, keyboard visibility, and cancel/save semantics where applicable.`;
  if (kind === 'action') return `Activate ${name} in ${parent}, verify VoiceOver name/state, touch target, duplicate-tap protection, and the expected result.`;
  return `Exercise ${name} from ${parent} in every applicable iOS permission, lifecycle, success, and failure state.`;
}

function groupMetadata<T extends { canonical_surface_id: string }>(rows: T[]): Array<T & { unique_component: string }> {
  const seen = new Set<string>();
  return rows.map((row) => {
    const first = !seen.has(row.canonical_surface_id);
    seen.add(row.canonical_surface_id);
    return { ...row, unique_component: first ? 'Yes' : 'No; grouped with canonical surface' };
  });
}

const groupingHeaders = [
  'canonical_surface_id',
  'occurrence_id',
  'canonical_name',
  'visible_label',
  'test_description',
  'parent_screen',
  'parent_modal',
  'source_file',
  'source_line',
  'trigger',
  'applicable_states',
  'applicable_roles',
  'evidence_id',
  'unique_component',
  'source_occurrence',
  'reachability_status',
  'parent_surface',
  'canonical_capability',
];

const screenRows = groupMetadata(discovery.screens.map((screen) => {
  const canonicalName = screen.routeName || humanize(screen.component);
  const status = reachability(screen.sourceFile, screen.registered);
  return {
    canonical_surface_id: `screen:${slug(screen.component)}:${slug(screen.routeName || screen.sourceFile)}`,
    occurrence_id: screen.id,
    canonical_name: canonicalName,
    visible_label: canonicalName,
    test_description: testDescription('screen', canonicalName, screen.entryPoints),
    parent_screen: screen.entryPoints,
    parent_modal: '',
    source_file: screen.sourceFile,
    source_line: screen.evidence.split(':').pop() || '1',
    trigger: screen.registered ? `Navigate to route ${screen.routeName}` : `Reach component ${screen.component} through its importing parent`,
    applicable_states: applicableScreenStates(screen.sourceFile),
    applicable_roles: inferredRoles(screen.sourceFile, screen.routeName),
    evidence_id: screen.evidence,
    source_occurrence: screen.evidence,
    reachability_status: status,
    parent_surface: screen.entryPoints,
    canonical_capability: '',
    screen_id: screen.id,
    route_name: screen.routeName,
    component_name: screen.component,
    navigator: screen.entryPoints,
    parent_route: screen.entryPoints === 'MainTabs' ? 'MainTabs' : '',
    entry_points: screen.entryPoints,
    allowed_roles: inferredRoles(screen.sourceFile, screen.routeName),
    authentication_required: screen.routeName === 'Login' ? 'No' : 'Conditional',
    demo_mode_behavior: /demo/i.test(sourceText(screen.sourceFile)) ? 'Demo branch present in source' : 'No explicit demo branch found',
    notification_entry: 'See notification route tests and platform inventory',
    deep_link_entry: 'See navigation route matrix and notification coordinator',
    screen_type: status,
    scroll_type: sourceText(screen.sourceFile).includes('FlatList')
      ? 'FlatList'
      : sourceText(screen.sourceFile).includes('SectionList')
        ? 'SectionList'
        : sourceText(screen.sourceFile).includes('ScrollView')
          ? 'ScrollView'
          : 'Non-scroll or custom',
    supported_orientation: 'portrait',
    contains_form: discovery.fields.some((item) => item.sourceFile === screen.sourceFile) ? 'Yes' : 'No',
    contains_modal: discovery.modals.some((item) => item.sourceFile === screen.sourceFile) ? 'Yes' : 'No',
    contains_list: /FlatList|SectionList/.test(sourceText(screen.sourceFile)) ? 'Yes' : 'No',
    contains_search: discovery.fields.some((item) => item.sourceFile === screen.sourceFile && /search/i.test(item.canonicalName)) ? 'Yes' : 'No',
    contains_platform_feature: discovery.platformFeatures.some((item) => item.sourceFile === screen.sourceFile) ? 'Yes' : 'No',
    loading_state: /ActivityIndicator|loading/i.test(sourceText(screen.sourceFile)) ? 'Applicable' : 'Not applicable by static source',
    empty_state: /Empty|No [A-Za-z]/.test(sourceText(screen.sourceFile)) ? 'Applicable' : 'Not applicable by static source',
    error_state: /error|failed|unavailable/i.test(sourceText(screen.sourceFile)) ? 'Applicable' : 'Not applicable by static source',
    offline_state: /offline|network/i.test(sourceText(screen.sourceFile)) ? 'Applicable' : 'Requires parent/network boundary',
    audited_small_iphone: 'BLOCKED',
    audited_standard_iphone: 'BLOCKED',
    audited_large_iphone: 'BLOCKED',
    audited_dynamic_type: 'BLOCKED',
    audited_dark_mode: 'BLOCKED',
    audited_voiceover: 'BLOCKED',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: `${screen.evidence}. ${blockedEvidence}`,
  };
}));

writeCsv(
  path.join(outputRoot, 'ios-screen-inventory.csv'),
  [
    ...groupingHeaders,
    'screen_id', 'route_name', 'component_name', 'navigator', 'parent_route', 'entry_points',
    'allowed_roles', 'authentication_required', 'demo_mode_behavior', 'notification_entry',
    'deep_link_entry', 'screen_type', 'scroll_type', 'supported_orientation', 'contains_form',
    'contains_modal', 'contains_list', 'contains_search', 'contains_platform_feature',
    'loading_state', 'empty_state', 'error_state', 'offline_state', 'audited_small_iphone',
    'audited_standard_iphone', 'audited_large_iphone', 'audited_dynamic_type',
    'audited_dark_mode', 'audited_voiceover', 'final_status', 'evidence',
  ],
  screenRows,
);

const modalRows = groupMetadata(discovery.modals.map((item) => {
  const parentScreen = parentRouteFor(item.sourceFile, item.screen);
  return {
    canonical_surface_id: item.canonicalSurfaceId,
    occurrence_id: item.id,
    canonical_name: item.canonicalName,
    visible_label: item.visibleLabel,
    test_description: testDescription('modal', item.canonicalName, parentScreen),
    parent_screen: parentScreen,
    parent_modal: item.parentModal,
    source_file: item.sourceFile,
    source_line: String(item.line),
    trigger: itemTrigger(item),
    applicable_states: applicableModalStates(item),
    applicable_roles: inferredRoles(item.sourceFile),
    evidence_id: item.evidence,
    source_occurrence: item.evidence,
    reachability_status: reachability(item.sourceFile),
    parent_surface: parentScreen,
    canonical_capability: '',
    modal_id: item.id,
    modal_kind: modalKind(item),
    dismissal_methods: item.tag === 'Alert.alert'
      ? 'Native alert actions'
      : attr(item, 'onRequestClose')
        ? `onRequestClose=${attr(item, 'onRequestClose')}`
        : 'Component or picker dismissal contract; inspect trigger row',
    backdrop_behavior: attr(item, 'transparent') ? `transparent=${attr(item, 'transparent')}` : 'Native/default presentation',
    swipe_behavior: attr(item, 'presentationStyle', 'Not declared'),
    keyboard_behavior: sourceText(item.sourceFile).includes('KeyboardAvoidingView') ? 'KeyboardAvoidingView present in source' : 'No keyboard wrapper required or found',
    safe_area_behavior: sourceText(item.sourceFile).includes('SafeAreaView') || sourceText(item.sourceFile).includes('useSafeAreaInsets') ? 'Safe-area API present in source' : 'Physical verification required',
    scroll_behavior: /ScrollView|FlatList|SectionList/.test(sourceText(item.sourceFile)) ? 'Scrollable/virtualized container present in source' : 'Compact-height verification required',
    accessibility_behavior: staticAccessibility(item),
    small_iphone_result: 'BLOCKED',
    large_iphone_result: 'BLOCKED',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: `${item.evidence}. ${blockedEvidence}`,
  };
}));

writeCsv(
  path.join(outputRoot, 'ios-modal-inventory.csv'),
  [
    ...groupingHeaders, 'modal_id', 'modal_kind', 'dismissal_methods', 'backdrop_behavior',
    'swipe_behavior', 'keyboard_behavior', 'safe_area_behavior', 'scroll_behavior',
    'accessibility_behavior', 'small_iphone_result', 'large_iphone_result', 'final_status', 'evidence',
  ],
  modalRows,
);

const fieldRows = groupMetadata(discovery.fields.map((item) => {
  const parentScreen = parentRouteFor(item.sourceFile, item.screen);
  return {
    canonical_surface_id: item.canonicalSurfaceId,
    occurrence_id: item.id,
    canonical_name: item.canonicalName,
    visible_label: item.visibleLabel,
    test_description: testDescription('field', item.canonicalName, parentScreen),
    parent_screen: parentScreen,
    parent_modal: item.parentModal,
    source_file: item.sourceFile,
    source_line: String(item.line),
    trigger: `Focus or open ${item.canonicalName}`,
    applicable_states: applicableFieldStates(item),
    applicable_roles: inferredRoles(item.sourceFile),
    evidence_id: item.evidence,
    source_occurrence: item.evidence,
    reachability_status: reachability(item.sourceFile),
    parent_surface: item.parentModal || parentScreen,
    canonical_capability: '',
    field_id: item.id,
    component: item.tag,
    field_type: item.tag,
    required: /required/i.test(item.snippet) ? 'Required by source contract' : 'Not declared on field JSX',
    editable_conditions: attr(item, 'editable', 'Default editable behavior'),
    disabled_conditions: attr(item, 'disabled', 'No disabled prop'),
    default_value: attr(item, 'defaultValue', attr(item, 'value', 'No value prop')),
    persisted_value_source: attr(item, 'value', 'Uncontrolled or custom component'),
    keyboard_type: attr(item, 'keyboardType', 'default'),
    text_content_type: attr(item, 'textContentType', 'not declared'),
    auto_capitalize: attr(item, 'autoCapitalize', 'default'),
    auto_correct: attr(item, 'autoCorrect', 'default'),
    secure_text_entry: attr(item, 'secureTextEntry', 'false/not declared'),
    return_key_type: attr(item, 'returnKeyType', 'not declared'),
    validation: attr(item, 'onBlur') || attr(item, 'onChangeText') || attr(item, 'onChange') || 'Parent form validation',
    error_message: 'Verify the associated parent-form validation state',
    max_length: attr(item, 'maxLength', 'not declared'),
    multiline: attr(item, 'multiline', 'false/not declared'),
    dynamic_type: 'BLOCKED',
    voiceover_label: staticAccessibility(item),
    focus_order: 'BLOCKED',
    keyboard_visibility_result: item.tag === 'Switch' ? 'NOT_APPLICABLE_WITH_PROOF' : 'BLOCKED',
    small_iphone_result: 'BLOCKED',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: `${item.evidence}. ${blockedEvidence}`,
  };
}));

writeCsv(
  path.join(outputRoot, 'ios-field-inventory.csv'),
  [
    ...groupingHeaders, 'field_id', 'component', 'field_type', 'required', 'editable_conditions',
    'disabled_conditions', 'default_value', 'persisted_value_source', 'keyboard_type',
    'text_content_type', 'auto_capitalize', 'auto_correct', 'secure_text_entry',
    'return_key_type', 'validation', 'error_message', 'max_length', 'multiline',
    'dynamic_type', 'voiceover_label', 'focus_order', 'keyboard_visibility_result',
    'small_iphone_result', 'final_status', 'evidence',
  ],
  fieldRows,
);

const actionRows = groupMetadata(discovery.actions.map((item) => {
  const parentScreen = parentRouteFor(item.sourceFile, item.screen);
  return {
    canonical_surface_id: item.canonicalSurfaceId,
    occurrence_id: item.id,
    canonical_name: item.canonicalName,
    visible_label: item.visibleLabel,
    test_description: testDescription('action', item.canonicalName, parentScreen),
    parent_screen: parentScreen,
    parent_modal: item.parentModal,
    source_file: item.sourceFile,
    source_line: String(item.line),
    trigger: itemTrigger(item),
    applicable_states: applicableActionStates(item),
    applicable_roles: inferredRoles(item.sourceFile),
    evidence_id: item.evidence,
    source_occurrence: item.evidence,
    reachability_status: reachability(item.sourceFile),
    parent_surface: item.parentModal || parentScreen,
    canonical_capability: '',
    action_id: item.id,
    component: item.tag,
    action_type: item.tag,
    enabled_conditions: attr(item, 'onPress', item.handlerName || 'Custom/default action'),
    disabled_conditions: attr(item, 'disabled', 'No disabled prop'),
    navigation_target: /navigate\(([^)]+)\)/.exec(attr(item, 'onPress'))?.[1] || 'No direct navigation target in JSX',
    destructive: /delete|remove|cancel|reject|trash|logout|end session/i.test(`${item.canonicalName} ${item.snippet}`) ? 'Possible destructive action' : 'No destructive cue found',
    accessibility_result: staticAccessibility(item),
    touch_target_result: 'BLOCKED',
    small_iphone_result: 'BLOCKED',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: `${item.evidence}. ${blockedEvidence}`,
  };
}));

writeCsv(
  path.join(outputRoot, 'ios-action-inventory.csv'),
  [
    ...groupingHeaders, 'action_id', 'component', 'action_type', 'enabled_conditions',
    'disabled_conditions', 'navigation_target', 'destructive', 'accessibility_result',
    'touch_target_result', 'small_iphone_result', 'final_status', 'evidence',
  ],
  actionRows,
);

const capabilityRows = groupMetadata(discovery.platformFeatures.map((item) => {
  const parentScreen = parentRouteFor(item.sourceFile, item.screen);
  const canonicalName = `${humanize(item.tag)} capability`;
  return {
    canonical_surface_id: `capability:${slug(item.tag)}`,
    occurrence_id: item.id,
    canonical_name: canonicalName,
    visible_label: humanize(item.tag),
    test_description: testDescription('capability', canonicalName, parentScreen),
    parent_screen: parentScreen,
    parent_modal: '',
    source_file: item.sourceFile,
    source_line: String(item.line),
    trigger: `Use ${humanize(item.tag)} from ${parentScreen}`,
    applicable_states: capabilityStates(item.tag),
    applicable_roles: inferredRoles(item.sourceFile),
    evidence_id: item.evidence,
    source_occurrence: item.evidence,
    reachability_status: reachability(item.sourceFile),
    parent_surface: parentScreen,
    canonical_capability: item.tag,
    feature_id: item.id,
    feature_type: item.tag,
    permission_required: ['camera-qr', 'push-notifications'].includes(item.tag) ? 'Yes' : 'Conditional',
    configuration_source: 'app.json, package.json, and source import/call site',
    foreground_state: 'BLOCKED',
    background_state: 'BLOCKED',
    denied_state: 'BLOCKED',
    settings_recovery: 'BLOCKED',
    native_build_impact: ['camera-qr', 'push-notifications'].includes(item.tag) ? 'Native configuration applies' : 'No source-only native change inferred',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: `${item.evidence}. ${blockedEvidence}`,
  };
}));

writeCsv(
  path.join(outputRoot, 'ios-platform-feature-inventory.csv'),
  [
    ...groupingHeaders, 'feature_id', 'feature_type', 'permission_required',
    'configuration_source', 'foreground_state', 'background_state', 'denied_state',
    'settings_recovery', 'native_build_impact', 'final_status', 'evidence',
  ],
  capabilityRows,
);

const registeredRouteCount = registeredScreens.length;
const reachableScreenRows = screenRows.filter((row) => row.reachability_status !== 'source_only_or_unreachable');
const uniqueReachableComponents = new Set(reachableScreenRows.map((row) => row.component_name)).size;
const unreachableScreenRows = screenRows.filter((row) => row.reachability_status === 'source_only_or_unreachable');
const uniqueScreenSourceFiles = new Set(screenRows.map((row) => row.source_file)).size;
const nativeAlertRows = modalRows.filter((row) => row.modal_kind === 'native_alert_call_site');
const customModalRows = modalRows.filter((row) => row.modal_kind === 'custom_modal_dialog_sheet_or_overlay');
const uniqueCustomModals = new Set(customModalRows.map((row) => row.canonical_surface_id)).size;
const uniqueFields = new Set(fieldRows.map((row) => row.canonical_surface_id)).size;
const uniqueActions = new Set(actionRows.map((row) => row.canonical_surface_id)).size;
const uniqueCapabilities = new Set(capabilityRows.map((row) => row.canonical_capability)).size;

writeCsv(
  path.join(outputRoot, 'ios-audit-taxonomy.csv'),
  ['category', 'unique_surfaces', 'source_occurrences', 'definition'],
  [
    { category: 'Registered navigation routes', unique_surfaces: registeredRouteCount, source_occurrences: registeredRouteCount, definition: 'RootStack and MainTabs route registrations.' },
    { category: 'Reachable screen components', unique_surfaces: uniqueReachableComponents, source_occurrences: reachableScreenRows.length, definition: 'Unique screen components reachable from App.tsx import graph or route registration.' },
    { category: 'Source-only or unreachable screen components', unique_surfaces: new Set(unreachableScreenRows.map((row) => row.component_name)).size, source_occurrences: unreachableScreenRows.length, definition: 'Screen-named source components not reachable from the current App.tsx import graph.' },
    { category: 'Unique screen source files', unique_surfaces: uniqueScreenSourceFiles, source_occurrences: screenRows.length, definition: 'Distinct source files represented by screen inventory rows.' },
    { category: 'Native Alert.alert call sites', unique_surfaces: new Set(nativeAlertRows.map((row) => row.canonical_surface_id)).size, source_occurrences: nativeAlertRows.length, definition: 'Native alert call sites; not counted as custom modal components.' },
    { category: 'Custom modal/dialog/sheet/overlay surfaces', unique_surfaces: uniqueCustomModals, source_occurrences: customModalRows.length, definition: 'React Native Modal and custom modal/dialog/sheet/overlay occurrences; excludes Alert.alert and DateTimePicker.' },
    { category: 'Fields', unique_surfaces: uniqueFields, source_occurrences: fieldRows.length, definition: 'Canonical field surfaces and JSX usage occurrences.' },
    { category: 'User actions', unique_surfaces: uniqueActions, source_occurrences: actionRows.length, definition: 'Canonical press/button/link/chip/tab actions and JSX usage occurrences.' },
    { category: 'iOS capabilities', unique_surfaces: uniqueCapabilities, source_occurrences: capabilityRows.length, definition: 'Canonical platform capabilities and import/call-site occurrences.' },
  ],
);

writeCsv(
  path.join(outputRoot, 'ios-device-test-matrix.csv'),
  [
    'device_class', 'device_model', 'ios_version', 'logical_width', 'logical_height',
    'orientation', 'appearance', 'text_size', 'availability', 'final_status', 'evidence',
  ],
  [
    'Smallest supported physical iPhone available',
    'Compact iPhone with notch',
    'Standard Dynamic Island iPhone',
    'Largest supported Pro Max iPhone',
  ].map((deviceClass) => ({
    device_class: deviceClass,
    device_model: '',
    ios_version: '',
    logical_width: '',
    logical_height: '',
    orientation: 'portrait',
    appearance: 'light app under light and dark system appearance',
    text_size: 'default, large, accessibility',
    availability: 'Registered physical iPhone build pending; no iOS simulator on Windows host',
    final_status: 'BLOCKED_WITH_EVIDENCE',
    evidence: blockedEvidence,
  })),
);

writeCsv(
  path.join(outputRoot, 'ios-audit-findings.csv'),
  [
    'finding_id', 'severity', 'screen', 'modal_or_field', 'device_class', 'ios_version',
    'reproduction_steps', 'expected_result', 'actual_result', 'root_cause', 'source_file',
    'line_number', 'fix', 'test', 'evidence_path', 'code_fix_status',
    'static_verification_status', 'runtime_verification_status', 'overall_status',
  ],
  [
    {
      finding_id: 'IOS-P1-001',
      severity: 'P1 High',
      screen: 'Educational Activity QR scanner and respiratory equipment scanners',
      modal_or_field: 'iOS camera permission prompt',
      device_class: 'All supported iPhones',
      ios_version: 'iOS 15.5+',
      reproduction_steps: 'Clean-install the internal build and request camera permission first from Educational Activity attendance scanning.',
      expected_result: 'The system prompt explains respiratory equipment identification and Educational Activity attendance QR scanning.',
      actual_result: 'The prior source description mentioned respiratory equipment only.',
      root_cause: 'The permission description predated the Educational Activities QR workflow.',
      source_file: 'app.json',
      line_number: '23',
      fix: 'Expanded NSCameraUsageDescription to cover both production camera purposes.',
      test: 'Static config guard passes; clean-install physical prompt evidence remains required.',
      evidence_path: 'docs/audits/ios/evidence/camera-permission/<device>/first-prompt.png',
      code_fix_status: 'PASS',
      static_verification_status: 'PASS',
      runtime_verification_status: 'BLOCKED_WITH_EVIDENCE',
      overall_status: 'BLOCKED_WITH_EVIDENCE',
    },
    {
      finding_id: 'IOS-P2-001',
      severity: 'P2 Medium',
      screen: 'Employee selector and Respiratory Equipment readiness sheet',
      modal_or_field: 'Icon-only close action and dismiss-only backdrops',
      device_class: 'All supported iPhones',
      ios_version: 'iOS 15.5+',
      reproduction_steps: 'Open each surface and navigate controls with VoiceOver.',
      expected_result: 'The close action has a meaningful name and decorative backdrops are not announced as unnamed controls.',
      actual_result: 'The prior source had an unlabeled close icon and accessible dismiss-only backdrops.',
      root_cause: 'Visual dismissal controls lacked an explicit accessibility contract.',
      source_file: 'app/components/EmployeeSearchPicker.tsx; app/RespiratoryEquipmentScreen.tsx',
      line_number: '111-126; 941-949',
      fix: 'Added a button role/name and excluded dismiss-only backdrops from the accessibility tree.',
      test: 'Static accessibility guard passes; physical VoiceOver focus and restoration evidence remains required.',
      evidence_path: 'docs/audits/ios/evidence/employee-search-picker/<device>/voiceover-close.png',
      code_fix_status: 'PASS',
      static_verification_status: 'PASS',
      runtime_verification_status: 'BLOCKED_WITH_EVIDENCE',
      overall_status: 'BLOCKED_WITH_EVIDENCE',
    },
    {
      finding_id: 'IOS-P2-002',
      severity: 'P2 Medium',
      screen: 'App Control and Portal fallback',
      modal_or_field: 'Safe Area containment',
      device_class: 'All supported iPhones',
      ios_version: 'iOS 15.5+',
      reproduction_steps: 'Open App Control and an unknown portal route on an iPhone with a notch.',
      expected_result: 'All content remains inside the device safe area.',
      actual_result: 'The newly registered screens used full-screen Views without a safe-area boundary.',
      root_cause: 'The new mobile-accessible routes did not yet use the existing safe-area APIs.',
      source_file: 'app/appControl/AppControlScreen.tsx; app/portal/PortalNotFoundScreen.tsx',
      line_number: '',
      fix: 'Wrapped both new screens and their loading or restricted states in SafeAreaView.',
      test: 'TypeScript and the complete iOS UI audit smoke pass; physical-device evidence remains required.',
      evidence_path: 'docs/audits/ios/evidence/app-control-safe-area/<device>/screen.png',
      code_fix_status: 'PASS',
      static_verification_status: 'PASS',
      runtime_verification_status: 'BLOCKED_WITH_EVIDENCE',
      overall_status: 'BLOCKED_WITH_EVIDENCE',
    },
  ],
);

type RuntimeSource = {
  inventory_type: string;
  occurrence_id: string;
  canonical_surface_id: string;
  canonical_name: string;
  parent_screen: string;
  parent_modal: string;
  source_file: string;
  source_line: string;
  trigger: string;
  applicable_states: string;
  applicable_roles: string;
  test_description: string;
  reachability_status: string;
};

const runtimeSources: RuntimeSource[] = [
  ...screenRows.map((row) => ({ inventory_type: 'screen', ...row })),
  ...modalRows.map((row) => ({ inventory_type: 'modal', ...row })),
  ...fieldRows.map((row) => ({ inventory_type: 'field', ...row })),
  ...actionRows.map((row) => ({ inventory_type: 'action', ...row })),
  ...capabilityRows.map((row) => ({ inventory_type: 'ios_capability', ...row })),
];

const runtimeRows = runtimeSources.map((row, index) => ({
  runtime_id: `IOS-RUNTIME-${String(index + 1).padStart(4, '0')}`,
  ...row,
  applicable_device_classes: 'registered test iPhone; repeat on compact, standard, and Pro Max before release',
  applicable_accessibility_modes: row.inventory_type === 'ios_capability'
    ? 'VoiceOver where interactive|default text|accessibility text|Reduce Motion'
    : 'VoiceOver|default text|accessibility text|Bold Text|Reduce Motion',
  required_evidence: `docs/audits/ios/evidence/${slug(row.parent_screen || row.canonical_name)}/<device>/<state>.png; one image may list multiple covered occurrence IDs`,
  status: 'BLOCKED_WITH_EVIDENCE',
  tester: '',
  device_model: '',
  ios_version: '',
  build_id: '',
  test_date: '',
  notes: '',
}));

writeCsv(
  path.join(outputRoot, 'ios-runtime-results.csv'),
  [
    'runtime_id', 'inventory_type', 'occurrence_id', 'canonical_surface_id',
    'canonical_name', 'parent_screen', 'parent_modal', 'source_file', 'source_line',
    'trigger', 'applicable_states', 'applicable_roles', 'test_description',
    'reachability_status', 'applicable_device_classes', 'applicable_accessibility_modes',
    'required_evidence', 'status', 'tester', 'device_model', 'ios_version', 'build_id',
    'test_date', 'notes',
  ],
  runtimeRows,
);

const invalidNameReasons = runtimeRows.flatMap((row) => {
  const name = row.canonical_name.trim();
  const reasons: string[] = [];
  if (/[{}<>]/.test(name)) reasons.push('unresolved JSX fragment');
  if (/\b(?:s|styles)\.[A-Za-z0-9_]+\b/.test(name)) reasons.push('StyleSheet expression');
  if (/^\d+$/.test(name)) reasons.push('numeric-only name');
  if (/^(label|placeholder|DateTimePicker|TextInput|Modal|TouchableOpacity|Pressable)$/i.test(name)) reasons.push('generic component-only name');
  if (/No direct JSX actions discovered/i.test(name)) reasons.push('missing action name');
  return reasons.map((reason) => `${row.occurrence_id}: ${reason}: ${name}`);
});
if (invalidNameReasons.length) {
  throw new Error(`Canonical-name normalization failed:\n${invalidNameReasons.join('\n')}`);
}

fs.mkdirSync(evidenceRoot, { recursive: true });
fs.writeFileSync(
  path.join(evidenceRoot, 'README.md'),
  [
    '# iOS Runtime Evidence',
    '',
    'No runtime row is passed by source inspection alone.',
    '',
    '- Host used for preparation: Windows 11',
    '- iOS Simulator: unavailable',
    '- Physical internal build: prepared separately by EAS Build',
    '- Evidence must use synthetic/demo data only',
    '',
    'Store evidence under `docs/audits/ios/evidence/<surface>/<device>/<state>.png`.',
    'One screenshot may support multiple rows when the screenshot notes and runtime results list every covered occurrence ID.',
    '',
  ].join('\n'),
  'utf8',
);

const acceptance: string[] = [
  '# DutySync Physical iPhone Acceptance',
  '',
  'This plan covers every canonical runtime row while preserving every source occurrence. Use synthetic/demo data only. A single screenshot may support related rows when all covered occurrence IDs are recorded in `ios-runtime-results.csv`.',
  '',
  '## Execution Matrix',
  '',
  '- Install the EAS internal-distribution build on the registered test iPhone.',
  '- Record exact device model, iOS version, build ID, tester, and date.',
  '- Execute the relevant rows under default and accessibility text sizes, VoiceOver, light and dark system appearance, online, slow-network, offline, background/resume, and clean-launch conditions where listed.',
  '- Repeat representative layouts on compact, standard, and Pro Max device classes before production approval.',
  '',
  '## Canonical Runtime Tests',
  '',
];

for (const row of runtimeRows) {
  acceptance.push(
    `### ${row.runtime_id}. ${cleanMarkdown(row.canonical_name)}`,
    '',
    `- Test ID: ${row.runtime_id}`,
    `- Covered occurrence ID: ${row.occurrence_id}`,
    `- Required role: ${cleanMarkdown(row.applicable_roles)}`,
    `- Prerequisite data: Synthetic/demo data needed for states: ${cleanMarkdown(row.applicable_states)}.`,
    `- Exact navigation path: ${cleanMarkdown(row.parent_screen || row.reachability_status)}`,
    `- Exact trigger: ${cleanMarkdown(row.trigger)}`,
    `- Exact action: ${cleanMarkdown(row.test_description)}`,
    '- Expected visual result: The surface respects safe areas, Dynamic Type, long Arabic/English content, contrast, touch targets, keyboard, and modal boundaries where applicable.',
    '- Expected functional result: The documented action/state completes once, preserves role and identity rules, and exposes a recoverable error or dismissal path where applicable.',
    `- Applicable device classes: ${row.applicable_device_classes}`,
    `- Applicable accessibility modes: ${row.applicable_accessibility_modes}`,
    `- Required evidence: ${row.required_evidence}`,
    '- Pass/Fail/Blocked: BLOCKED_WITH_EVIDENCE',
    '- Tester: __________',
    '- Device model: __________',
    '- iOS version: __________',
    '- Build ID: __________',
    '- Date: __________',
    '- Notes: __________',
    '',
  );
}

fs.writeFileSync(path.join(outputRoot, 'ios-physical-device-acceptance.md'), `${acceptance.join('\n')}\n`, 'utf8');

console.log(JSON.stringify({
  registeredRoutes: registeredRouteCount,
  uniqueReachableScreenComponents: uniqueReachableComponents,
  sourceOnlyOrUnreachableComponents: new Set(unreachableScreenRows.map((row) => row.component_name)).size,
  uniqueScreenSourceFiles,
  nativeAlertCallSites: nativeAlertRows.length,
  uniqueCustomModalSurfaces: uniqueCustomModals,
  customModalOccurrences: customModalRows.length,
  uniqueFields,
  fieldOccurrences: fieldRows.length,
  uniqueActions,
  actionOccurrences: actionRows.length,
  uniqueIosCapabilities: uniqueCapabilities,
  iosCapabilityOccurrences: capabilityRows.length,
  runtimeRows: runtimeRows.length,
  rawInvalidNames: invalidNameReasons.length,
}, null, 2));
