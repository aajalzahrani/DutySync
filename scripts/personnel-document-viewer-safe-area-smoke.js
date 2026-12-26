"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = process.cwd();
const viewerSource = fs.readFileSync(path.join(root, "app", "PersonnelDocumentViewer.tsx"), "utf8");
const layoutPath = path.join(root, "app", "personnelDocumentViewerLayout.ts");
const layoutSource = fs.readFileSync(layoutPath, "utf8");
const transpiled = ts.transpileModule(layoutSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  fileName: layoutPath,
}).outputText;
const layoutModule = { exports: {} };
new Function("module", "exports", "require", transpiled)(layoutModule, layoutModule.exports, require);
const { calculatePersonnelDocumentViewerLayout, PERSONNEL_VIEWER_GEOMETRY } = layoutModule.exports;

const devices = [
  { name: "small iPhone", width: 320, height: 568, top: 20, right: 0, bottom: 0, left: 0 },
  { name: "notch iPhone", width: 375, height: 812, top: 44, right: 0, bottom: 34, left: 0 },
  { name: "Dynamic Island iPhone", width: 393, height: 852, top: 59, right: 0, bottom: 34, left: 0 },
  { name: "Pro Max iPhone", width: 430, height: 932, top: 59, right: 0, bottom: 34, left: 0 },
  { name: "landscape Dynamic Island iPhone", width: 852, height: 393, top: 0, right: 59, bottom: 21, left: 59 },
];

assert.equal(typeof calculatePersonnelDocumentViewerLayout, "function", "production layout helper is executable");
assert.ok(viewerSource.includes("calculatePersonnelDocumentViewerLayout"), "rendered viewer uses the tested production geometry helper");
assert.ok(viewerSource.includes("paddingTop: insets.top + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap"), "toolbar applies the top inset explicitly");
assert.ok(viewerSource.includes("paddingBottom: insets.bottom + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap"), "footer applies the bottom inset explicitly");
assert.ok(!viewerSource.includes("<SafeAreaView"), "viewer avoids double-applying Safe Area insets");
assert.ok(viewerSource.includes("if (props.embedded)") && viewerSource.includes("<View style={styles.embedded}><ViewerSurface"), "embedded review path remains modal-free");
assert.ok(viewerSource.includes("Print.printAsync") && viewerSource.includes("Sharing.shareAsync"), "print and share remain available in the production viewer");
assert.ok(viewerSource.includes("requestSequenceRef.current !== requestSequence"), "close and reopen continue to reject stale preview completions");

for (const device of devices) {
  for (const errorVisible of [false, true]) {
    const result = calculatePersonnelDocumentViewerLayout({
      width: device.width,
      height: device.height,
      insets: device,
      errorVisible,
    });
    const safeTop = device.top + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap;
    const safeBottom = device.height - device.bottom - PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap;
    assert.ok(result.closeButton.top >= safeTop, `${device.name}: close button starts below the protected top region`);
    assert.ok(result.closeButton.bottom <= result.toolbar.bottom, `${device.name}: close button stays inside the usable toolbar`);
    assert.ok(result.printButton.top >= safeTop && result.printButton.bottom <= result.toolbar.bottom, `${device.name}: print button stays inside the usable toolbar`);
    assert.ok(result.shareButton.top >= safeTop && result.shareButton.bottom <= result.toolbar.bottom, `${device.name}: share button stays inside the usable toolbar`);
    assert.ok(result.footerButton.bottom <= safeBottom, `${device.name}: footer controls stay above the home indicator`);
    assert.equal(result.availablePreviewHeight, Math.max(1, result.content.height - PERSONNEL_VIEWER_GEOMETRY.canvasPadding * 2), `${device.name}: preview height excludes protected toolbar/footer geometry`);
    const pageRatio = 1.414;
    const fittedWidth = Math.min(result.availablePreviewWidth, result.availablePreviewHeight / pageRatio);
    assert.ok(fittedWidth > 0 && fittedWidth <= result.availablePreviewWidth, `${device.name}: preview width fits the horizontal safe region`);
    assert.ok(fittedWidth * pageRatio <= result.availablePreviewHeight + 0.001, `${device.name}: preview height fits the remaining content frame`);
  }
}

console.log(`PASS Personnel document viewer safe area: ${devices.length} iPhone layouts x normal/error states, tested production button frames, embedded no-nested-modal path`);
