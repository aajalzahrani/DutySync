import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const projectRoot = path.resolve(__dirname, '..');

export type SourceItem = {
  id: string;
  canonicalSurfaceId: string;
  sourceFile: string;
  line: number;
  component: string;
  screen: string;
  tag: string;
  label: string;
  canonicalName: string;
  visibleLabel: string;
  handlerName: string;
  parentModal: string;
  attributes: Record<string, string>;
  snippet: string;
  evidence: string;
};

export type ScreenItem = {
  id: string;
  routeName: string;
  component: string;
  sourceFile: string;
  registered: boolean;
  entryPoints: string;
  evidence: string;
};

export type AuditDiscovery = {
  screens: ScreenItem[];
  modals: SourceItem[];
  fields: SourceItem[];
  actions: SourceItem[];
  platformFeatures: SourceItem[];
};

const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx']);
const ignoredDirectories = new Set([
  'node_modules',
  '.git',
  '.expo',
  'dist',
  'android',
  'ios',
  'functions',
  'docs',
  'scripts',
  'audit-input-period5',
  'audit-output',
]);

function toPosix(value: string): string {
  return value.replace(/\\/g, '/');
}

function walk(directory: string): string[] {
  const result: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...walk(absolute));
      continue;
    }
    if (sourceExtensions.has(path.extname(entry.name))) result.push(absolute);
  }
  return result;
}

function slug(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function tagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText();
}

function stringAttribute(node: ts.JsxOpeningLikeElement, name: string): string {
  const attribute = node.attributes.properties.find(
    (item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === name,
  );
  if (!attribute?.initializer) return '';
  if (ts.isStringLiteral(attribute.initializer)) return attribute.initializer.text.trim();
  if (
    ts.isJsxExpression(attribute.initializer)
    && attribute.initializer.expression
    && ts.isStringLiteralLike(attribute.initializer.expression)
  ) {
    return attribute.initializer.expression.text.trim();
  }
  return attribute.initializer.getText().replace(/^[{"]+|[}"]+$/g, '').trim();
}

function attributesOf(node: ts.JsxOpeningLikeElement): Record<string, string> {
  return Object.fromEntries(node.attributes.properties.flatMap((item) => {
    if (!ts.isJsxAttribute(item)) return [];
    const name = item.name.getText();
    if (!item.initializer) return [[name, 'true']];
    if (ts.isStringLiteral(item.initializer)) return [[name, item.initializer.text.trim()]];
    if (ts.isJsxExpression(item.initializer)) {
      return [[name, item.initializer.expression?.getText().trim() || 'true']];
    }
    return [[name, item.initializer.getText().trim()]];
  }));
}

function humanizeIdentifier(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(set|handle|on)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function humanText(value: string): string {
  const quoted = Array.from(value.matchAll(/['"`]([^'"`]{2,100})['"`]/g), (match) => match[1])
    .filter((item) => !/^#(?:[0-9a-f]{3,8})$/i.test(item))
    .filter((item) => !/^(ios|android|true|false|button|none|row|column)$/i.test(item))
    .filter((item) => !/^[A-Za-z0-9_-]+\.(?:tsx?|jsx?)$/i.test(item));
  if (quoted.length) return quoted.join(' / ').replace(/\s+/g, ' ').trim().slice(0, 180);
  if (/[?]?\.\w|=>|===|!==|&&|\|\||\bas\s+any\b|\b(?:colors|s|styles)\./.test(value)) return '';
  const candidate = value;
  return candidate
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\b(s|styles)\.[A-Za-z0-9_]+\b/g, ' ')
    .replace(/[()[\]{}<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:;,./|+-]+|[\s:;,./|+-]+$/g, '')
    .trim()
    .slice(0, 180);
}

function childText(node: ts.JsxElement): string {
  const labels: string[] = [];
  function visit(child: ts.Node) {
    if (ts.isJsxText(child)) {
      const text = child.text.replace(/\s+/g, ' ').trim();
      if (text) labels.push(text);
      return;
    }
    if (ts.isJsxExpression(child) && child.expression) {
      ts.forEachChild(child.expression, visit);
      return;
    }
    ts.forEachChild(child, visit);
  }
  node.children.forEach(visit);
  return Array.from(new Set(labels)).slice(0, 5).join(' / ').slice(0, 180);
}

function nearbyVisibleText(node: ts.Node): string {
  const parent = node.parent;
  if (!parent || (!ts.isJsxElement(parent) && !ts.isJsxFragment(parent))) return '';
  const children = parent.children;
  const index = children.findIndex((child) => child === node || child === node.parent);
  if (index <= 0) return '';
  for (let cursor = index - 1; cursor >= Math.max(0, index - 3); cursor -= 1) {
    const sibling = children[cursor];
    if (ts.isJsxElement(sibling)) {
      const text = childText(sibling);
      if (text) return text;
    }
  }
  return '';
}

function handlerName(attributes: Record<string, string>): string {
  for (const key of ['onPress', 'onChangeText', 'onChange', 'onSelect', 'onValueChange', 'onConfirm']) {
    const value = attributes[key];
    if (!value) continue;
    const direct = /^([A-Za-z_$][\w$]*)$/.exec(value)?.[1];
    if (direct) return humanizeIdentifier(direct);
    const calls = Array.from(value.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g), (match) => match[1])
      .filter((name) => !['if', 'String', 'Boolean', 'Array', 'Math'].includes(name));
    if (calls.length) return humanizeIdentifier(calls[calls.length - 1]);
  }
  return '';
}

function parentModalName(node: ts.Node, source: ts.SourceFile): string {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isJsxElement(current)) {
      const tag = tagName(current.openingElement);
      if (isModalTag(tag)) return `${humanizeIdentifier(tag)} at line ${lineOf(source, current.openingElement)}`;
    }
    current = current.parent;
  }
  return '';
}

function canonicalItemName(input: {
  kind: string;
  screen: string;
  tag: string;
  line: number;
  explicitLabel: string;
  visibleLabel: string;
  nearbyLabel: string;
  handler: string;
}): string {
  const candidates = [
    humanText(input.explicitLabel),
    humanText(input.visibleLabel),
    humanText(input.nearbyLabel),
    /^(set|update)\s+(draft|state|value|data|item|selected)$/i.test(input.handler)
      ? ''
      : humanText(input.handler),
  ].filter((value) => (
    value
    && !/^(label|placeholder|title|message|value|name|action|success)$/i.test(value)
    && !/^\d+(?:[.,]\d+)?$/.test(value)
  ));
  const screenName = humanizeIdentifier(input.screen).replace(/\bScreen\b$/i, '').trim();
  const fallbackKind = input.kind.startsWith('action')
    ? 'action'
    : input.kind.startsWith('field')
      ? input.tag === 'DateTimePicker'
        ? 'date/time picker'
        : input.tag === 'Switch'
          ? 'switch'
          : 'field'
      : input.kind.startsWith('modal')
        ? input.tag === 'Alert.alert'
          ? 'application alert'
          : 'dialog'
        : 'item';
  let name = candidates[0] || `${screenName} ${fallbackKind} at line ${input.line}`;
  const lowered = name.toLowerCase();
  if (input.kind.startsWith('action') && !/\b(button|link|tab|action|chip)\b/.test(lowered)) {
    name += ' button';
  } else if (input.kind.startsWith('field')) {
    if (input.tag === 'DateTimePicker' && !/\b(date|time) picker\b/.test(lowered)) name += ' date/time picker';
    else if (/TextInput$/.test(input.tag) && !/\b(field|input|search)\b/.test(lowered)) name += ' field';
    else if (input.tag === 'Switch' && !/\bswitch\b/.test(lowered)) name += ' switch';
  } else if (input.kind.startsWith('modal') && !/\b(alert|dialog|modal|sheet|overlay|picker)\b/.test(lowered)) {
    name += input.tag === 'Alert.alert' ? ' alert' : ' dialog';
  }
  return humanText(name) || `${humanizeIdentifier(input.screen)} item ${input.line}`;
}

function componentName(source: ts.SourceFile): string {
  let fallback = path.basename(source.fileName, path.extname(source.fileName));
  source.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      const isDefault = node.modifiers?.some((item) => item.kind === ts.SyntaxKind.DefaultKeyword);
      if (isDefault || node.name.text.endsWith('Screen')) fallback = node.name.text;
    }
    if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) {
      fallback = node.expression.text;
    }
  });
  return fallback;
}

function importMap(appSource: ts.SourceFile): Map<string, string> {
  const result = new Map<string, string>();
  for (const statement of appSource.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const moduleName = String((statement.moduleSpecifier as ts.StringLiteral).text || '');
    if (!moduleName.startsWith('./')) continue;
    const defaultImport = statement.importClause.name?.text;
    if (!defaultImport) continue;
    const absoluteBase = path.resolve(projectRoot, moduleName);
    const resolved = ['.tsx', '.ts', '.jsx', '.js']
      .map((extension) => `${absoluteBase}${extension}`)
      .find(fs.existsSync);
    if (resolved) result.set(defaultImport, toPosix(path.relative(projectRoot, resolved)));
  }
  return result;
}

function discoverRegisteredRoutes(appSource: ts.SourceFile): Array<{
  routeName: string;
  component: string;
  line: number;
  navigator: string;
}> {
  const routes: Array<{ routeName: string; component: string; line: number; navigator: string }> = [];
  function visit(node: ts.Node) {
    if (ts.isJsxSelfClosingElement(node)) {
      const tag = tagName(node);
      if (tag === 'Stack.Screen') {
        const routeName = stringAttribute(node, 'name');
        const component = stringAttribute(node, 'component');
        if (routeName && component) {
          routes.push({ routeName, component, line: lineOf(appSource, node), navigator: 'RootStack' });
        }
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'tabs') {
      const text = node.initializer?.getText(appSource) || '';
      const matcher = /name:\s*['"]([^'"]+)['"][\s\S]*?component:\s*([A-Za-z0-9_]+)/g;
      let match: RegExpExecArray | null;
      while ((match = matcher.exec(text))) {
        routes.push({
          routeName: match[1],
          component: match[2],
          line: lineOf(appSource, node),
          navigator: 'MainTabs',
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(appSource);
  return routes;
}

function nearestScreenName(sourceFile: string, component: string): string {
  const basename = path.basename(sourceFile, path.extname(sourceFile));
  return basename.endsWith('Screen') ? basename : component;
}

function sourceItem(
  kind: string,
  sourceFile: string,
  source: ts.SourceFile,
  node: ts.Node,
  component: string,
  tag: string,
  label: string,
  attributes: Record<string, string> = {},
): SourceItem {
  const line = lineOf(source, node);
  const screen = nearestScreenName(sourceFile, component);
  const visibleLabel = ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent)
    ? childText(node.parent)
    : '';
  const handler = handlerName(attributes);
  const canonicalName = canonicalItemName({
    kind,
    screen,
    tag,
    line,
    explicitLabel: label,
    visibleLabel: kind.startsWith('modal') ? visibleLabel.split(' / ')[0] : visibleLabel,
    nearbyLabel: nearbyVisibleText(node).split(' / ')[0],
    handler,
  });
  return {
    id: `${kind}-${slug(sourceFile)}-${line}-${slug(tag)}`,
    canonicalSurfaceId: `${kind.replace(/-.+$/, '')}:${slug(sourceFile)}:${slug(canonicalName)}`,
    sourceFile,
    line,
    component,
    screen,
    tag,
    label: humanText(label) || canonicalName,
    canonicalName,
    visibleLabel: humanText(visibleLabel) || humanText(label) || 'No explicit visible label',
    handlerName: handler,
    parentModal: parentModalName(node, source),
    attributes,
    snippet: node.getText(source).replace(/\s+/g, ' ').slice(0, 500),
    evidence: `${sourceFile}:${line}`,
  };
}

function isModalTag(tag: string): boolean {
  return tag === 'Modal'
    || tag === 'DateTimePicker'
    || /(Modal|BottomSheet|ActionSheet|Overlay|Popover|PeoplePicker)$/.test(tag);
}

function isFieldTag(tag: string): boolean {
  return ['TextInput', 'Switch', 'Picker', 'DateTimePicker'].includes(tag)
    || /(Input|Picker|Selector|Select|SearchField|Checkbox|RadioGroup|SegmentedControl)$/.test(tag);
}

function isActionTag(tag: string): boolean {
  return ['TouchableOpacity', 'TouchableHighlight', 'Pressable', 'Button'].includes(tag)
    || /(Button|Action|Link|Chip|Tab)$/.test(tag);
}

function platformMatches(sourceFile: string, source: string): Array<[string, number, string]> {
  const patterns: Array<[RegExp, string]> = [
    [/expo-notifications|addNotificationResponseReceivedListener|addNotificationReceivedListener/g, 'push-notifications'],
    [/expo-camera|CameraView|BarCodeScanner/g, 'camera-qr'],
    [/expo-document-picker|DocumentPicker/g, 'document-picker'],
    [/expo-image-picker|ImagePicker/g, 'image-picker'],
    [/expo-sharing|Share\.share|Sharing\./g, 'share-sheet'],
    [/expo-print|Print\./g, 'print-pdf'],
    [/expo-mail-composer|MailComposer\./g, 'mail-composer'],
    [/Linking\.openURL|Linking\.openSettings/g, 'external-link'],
    [/AppState\.addEventListener/g, 'app-lifecycle'],
    [/expo-updates|Updates\./g, 'ota-updates'],
  ];
  const result: Array<[string, number, string]> = [];
  const lines = source.split(/\r?\n/);
  for (const [pattern, feature] of patterns) {
    lines.forEach((line, index) => {
      pattern.lastIndex = 0;
      if (pattern.test(line)) result.push([feature, index + 1, `${sourceFile}:${index + 1}`]);
    });
  }
  return result;
}

export function discoverIosAuditSurface(): AuditDiscovery {
  const files = [path.join(projectRoot, 'App.tsx'), ...walk(path.join(projectRoot, 'app'))]
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort();
  const appPath = path.join(projectRoot, 'App.tsx');
  const appText = fs.readFileSync(appPath, 'utf8');
  const appSource = ts.createSourceFile(appPath, appText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imports = importMap(appSource);
  const registeredRoutes = discoverRegisteredRoutes(appSource);
  const routeByComponent = new Map(registeredRoutes.map((item) => [item.component, item]));

  const screens: ScreenItem[] = registeredRoutes.map((route) => ({
    id: `route-${slug(route.routeName)}`,
    routeName: route.routeName,
    component: route.component,
    sourceFile: imports.get(route.component) || 'App.tsx',
    registered: true,
    entryPoints: route.navigator,
    evidence: `App.tsx:${route.line}`,
  }));
  const knownScreenFiles = new Set(screens.map((item) => item.sourceFile));
  const modals: SourceItem[] = [];
  const fields: SourceItem[] = [];
  const actions: SourceItem[] = [];
  const platformFeatures: SourceItem[] = [];

  for (const absolute of files) {
    const sourceFile = toPosix(path.relative(projectRoot, absolute));
    const text = fs.readFileSync(absolute, 'utf8');
    const source = ts.createSourceFile(
      absolute,
      text,
      ts.ScriptTarget.Latest,
      true,
      path.extname(absolute).toLowerCase().includes('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const component = componentName(source);
    if (
      path.basename(sourceFile).match(/Screen\.(tsx|ts|jsx|js)$/)
      && !knownScreenFiles.has(sourceFile)
    ) {
      const route = routeByComponent.get(component);
      screens.push({
        id: `source-screen-${slug(sourceFile)}`,
        routeName: route?.routeName || '',
        component,
        sourceFile,
        registered: Boolean(route),
        entryPoints: route ? route.navigator : 'No App.tsx registration found',
        evidence: route ? `App.tsx:${route.line}` : `${sourceFile}:1`,
      });
      knownScreenFiles.add(sourceFile);
    }

    function visit(node: ts.Node) {
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        const tag = tagName(node);
        const label = stringAttribute(node, 'accessibilityLabel')
          || stringAttribute(node, 'label')
          || stringAttribute(node, 'title')
          || stringAttribute(node, 'placeholder');
        const attributes = attributesOf(node);
        if (isModalTag(tag)) modals.push(sourceItem('modal', sourceFile, source, node, component, tag, label, attributes));
        if (isFieldTag(tag)) fields.push(sourceItem('field', sourceFile, source, node, component, tag, label, attributes));
        if (isActionTag(tag)) {
          const textLabel = ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent)
            ? childText(node.parent)
            : '';
          actions.push(sourceItem('action', sourceFile, source, node, component, tag, label || textLabel, attributes));
        }
      }
      if (
        ts.isCallExpression(node)
        && ts.isPropertyAccessExpression(node.expression)
        && node.expression.expression.getText(source) === 'Alert'
        && node.expression.name.text === 'alert'
      ) {
        const title = node.arguments[0]
          ? humanText(node.arguments[0].getText(source)) || 'Application message'
          : 'Application message';
        modals.push(sourceItem('modal-alert', sourceFile, source, node, component, 'Alert.alert', title));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);

    for (const [feature, line, evidence] of platformMatches(sourceFile, text)) {
      platformFeatures.push({
        id: `platform-${slug(sourceFile)}-${line}-${feature}`,
        sourceFile,
        line,
        component,
        screen: nearestScreenName(sourceFile, component),
        tag: feature,
        label: feature,
        canonicalSurfaceId: `capability:${feature}`,
        canonicalName: humanizeIdentifier(feature),
        visibleLabel: humanizeIdentifier(feature),
        handlerName: '',
        parentModal: '',
        attributes: {},
        snippet: '',
        evidence,
      });
    }
  }

  const unique = <T extends { id: string }>(items: T[]) =>
    Array.from(new Map(items.map((item) => [item.id, item])).values());
  return {
    screens: unique(screens).sort((left, right) => left.id.localeCompare(right.id)),
    modals: unique(modals).sort((left, right) => left.id.localeCompare(right.id)),
    fields: unique(fields).sort((left, right) => left.id.localeCompare(right.id)),
    actions: unique(actions).sort((left, right) => left.id.localeCompare(right.id)),
    platformFeatures: unique(platformFeatures).sort((left, right) => left.id.localeCompare(right.id)),
  };
}

export function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function writeCsv(filePath: string, headers: string[], rows: Array<Record<string, unknown>>) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const content = [
    headers.map(csvEscape).join(','),
    ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(',')),
  ].join('\n');
  fs.writeFileSync(filePath, `${content}\n`, 'utf8');
}

export function readCsv(filePath: string): Array<Record<string, string>> {
  const input = fs.readFileSync(filePath, 'utf8');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field.replace(/\r$/, ''));
      if (row.some((value) => value.length)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [headers = [], ...values] = rows;
  return values.map((items) => Object.fromEntries(headers.map((header, index) => [header, items[index] || ''])));
}
