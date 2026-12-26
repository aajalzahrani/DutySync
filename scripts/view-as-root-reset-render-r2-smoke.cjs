'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const raw = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');
const tree = ts.createSourceFile('App.tsx', raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let passed = 0;
function check(name, action) { action(); passed++; console.log('PASS ' + name); }
function extracted(name) {
  const matches = tree.statements.filter((statement) =>
    (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name);
  assert.equal(matches.length, 1, 'Exactly one ' + name);
  return matches[0].getText(tree);
}
const coordinatorCode = extracted('ViewAsNavigationCoordinator');
const classCode = extracted('ViewAsPreviewRenderBoundary');
const guardCode = extracted('MainTabsPreviewGuard');
const t = ts.transpileModule(`${coordinatorCode}\n${classCode}\n${guardCode}`, {
  fileName: 'view-as-root-reset.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React },
});
assert.equal(t.diagnostics?.filter((d) => d.category === ts.DiagnosticCategory.Error).length || 0, 0);
let session = { viewAsKey: 'real-user', isViewAsActive: false, currentUser: { authUid: 'real-auth', role: 'owner' }, verificationStatus: 'verified', exitViewAs: () => {} };
let ref; let ready = true;
const rootReset = [];
const React = {
  Component: class Component { constructor(props) { this.props = props; } },
  useRef: (initial) => ref || (ref = { current: initial }),
  useLayoutEffect: (callback) => callback(),
  createElement: (component, props, ...children) => ({ component, props, children }),
};
const ctx = {
  React,
  useAppSession: () => session,
  navigationRef: {
    isReady: () => ready,
    reset: () => { throw new Error('Nested navigator RESET is forbidden'); },
    resetRoot: (state) => rootReset.push(state),
  },
  MainTabs: () => 'MainTabs',
  SafeAreaView: 'SafeAreaView', Text: 'Text', TouchableOpacity: 'TouchableOpacity',
  colors: { cream: '#fff', navy: '#000', mutedText: '#555' },
  console: { warn: () => {} },
};
vm.runInNewContext(`${t.outputText}\nthis.result={ViewAsNavigationCoordinator,ViewAsPreviewRenderBoundary,MainTabsPreviewGuard}`, ctx);
const { ViewAsNavigationCoordinator: coordinator, ViewAsPreviewRenderBoundary: Boundary, MainTabsPreviewGuard: Guard } = ctx.result;
function actionName() { return rootReset.at(-1)?.routes?.[0]?.name; }
coordinator();
check('Real Owner remains on original navigator', () => assert.equal(rootReset.length, 0));
session = { ...session, isViewAsActive: true, viewAsKey: 'view-as:employee:A:employee', verificationStatus: 'loading' };
coordinator();
check('Transition pending while session verification is not complete', () => assert.equal(rootReset.length, 0));
session = { ...session, verificationStatus: 'verified' };
ready = false; coordinator();
check('Transition pending while root navigation is not ready', () => assert.equal(rootReset.length, 0));
ready = true; coordinator();
check('Pending preview resets the root stack to Home', () => {
  assert.equal(rootReset.length, 1);
  assert.equal(actionName(), 'MainTabs');
  assert.equal(rootReset.at(-1).routes[0].params.screen, 'HomeTab');
});
coordinator();
check('Same viewer transition never resets navigation twice', () => assert.equal(rootReset.length, 1));
session = { ...session, viewAsKey: 'view-as:employee:B:supervisor' }; coordinator();
check('Switch between selected employees resets root stack', () => assert.equal(rootReset.length, 2));
session = { ...session, viewAsKey: 'real-user', isViewAsActive: false }; coordinator();
check('Exit preview resets the root stack to Home', () => assert.equal(rootReset.length, 3));
session = { ...session, viewAsKey: 'view-as:employee:C:employee', isViewAsActive: true }; coordinator();
session = { ...session, currentUser: null, verificationStatus: 'signed_out' }; coordinator();
check('No authenticated session redirects root to Login', () => assert.equal(actionName(), 'Login'));
let exits = 0;
const b = new Boundary({ onExit: () => { exits++; }, children: { normalScreen: true } });
check('Preview render boundary preserves successful Home', () => assert.equal(b.render().normalScreen, true));
b.state = Boundary.getDerivedStateFromError();
const fallback = b.render();
function descend(node) {
  if (typeof node === 'string') return [node];
  if (!node || typeof node !== 'object') return [];
  return [node.component, ...((node.children || []).flatMap(descend))];
}
const parts = descend(fallback).filter(Boolean).map(String).join('|');
check('Preview render failure produces an explicit recovery screen', () => {
  assert.match(parts, /Employee preview could not open/);
  assert.match(parts, /Exit View As/);
  assert.doesNotMatch(parts, /real-auth|employee:C/);
});
function button(node) {
  if (node?.component === 'TouchableOpacity') return node;
  for (const child of node?.children || []) { const result = button(child); if (result) return result; }
  return null;
}
const exitBtn = button(fallback);
check('Recovery button exits Preview without altering a real user account', () => {
  assert.equal(typeof exitBtn?.props?.onPress, 'function');
  exitBtn.props.onPress();
  assert.equal(exits, 1);
});
session = { ...session, isViewAsActive: false };
check('Real session does not wrap its MainTabs in Preview error boundary', () => {
  assert.notEqual(Guard({}).component, Boundary);
});
session = { ...session, isViewAsActive: true, viewAsKey: 'view-as:employee:Z:employee' };
check('Active preview has its own isolated error boundary', () => {
  const res = Guard({});
  assert.equal(res.component, Boundary);
  assert.equal(res.props.key, session.viewAsKey);
});
console.log('VIEW AS ROOT RESET + RENDER RECOVERY ' + passed + '/' + passed + ' PASS (simulated, device not tested)');
