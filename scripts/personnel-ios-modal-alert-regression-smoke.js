"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = process.argv[2] || process.cwd();
let checks = 0;
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n"); }
function check(condition, label) { assert.ok(condition, label); checks += 1; console.log(`PASS ${checks}: ${label}`); }
function sliceBetween(text, start, end) {
  const a = text.indexOf(start);
  const b = text.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `slice ${start} -> ${end}`);
  return text.slice(a, b);
}

const personnel = read("app/PersonnelFileScreen.tsx");
const center = read("app/StaffPersonnelFileLookupScreen.tsx");
const modalAlert = read("app/components/DutySyncModalAlert.tsx");
const viewer = read("app/PersonnelDocumentViewer.tsx");

check(modalAlert.includes("useDutySyncModalAlert"), "reusable modal-safe DutySync alert hook exists");
check(!modalAlert.includes("<Modal") && !/import\s*\{[^}]*\bModal\b[^}]*\}\s*from\s*['"]react-native['"]/.test(modalAlert), "modal-safe alert opens no second React Native Modal surface");
check(modalAlert.includes("StyleSheet.absoluteFillObject"), "modal-safe alert stays inside the current modal as an absolute overlay");
check(modalAlert.includes("SUCCESS") && modalAlert.includes("CHECK DETAILS") && modalAlert.includes("CONFIRM ACTION"), "modal-safe alert preserves DutySync AppAlert tone language");
check(modalAlert.includes("colors.navy") && modalAlert.includes("shadow.soft"), "modal-safe alert uses DutySync visual tokens");

const employeeModal = sliceBetween(personnel, "function PersonnelSubmissionModal", "function toPersonnelIsoDate");
check(personnel.includes("useDutySyncModalAlert"), "employee Personnel File uses modal-safe alert surface");
check(!employeeModal.includes("Alert.alert("), "employee submission modal never stacks global AppAlert over its RN Modal");
check(employeeModal.includes("{modalAlert.element}"), "employee submission modal renders feedback inside its existing modal layer");
check(employeeModal.includes("busy || modalAlert.visible ? undefined : onClose"), "employee submission modal cannot dismiss underneath active feedback");
check(employeeModal.includes("[{ text: 'Done', onPress: () => { void onSubmitted(); } }]"), "successful employee submission closes only after premium feedback acknowledgement");
check(!employeeModal.includes("await onSubmitted();\n    } catch"), "employee success no longer dismisses the sheet before feedback is presented");

check(!center.includes("showSystemAlert"), "Personnel Control Center no longer falls back to native system alert styling");
const reviewModal = sliceBetween(center, "function ReviewModal", "function EmployeeModal");
const employeeControlModal = sliceBetween(center, "function EmployeeModal", "function ControlCredentialUpdateModal");
const credentialControlModal = sliceBetween(center, "function ControlCredentialUpdateModal", "function RequirementEditor");
const requirementEditor = center.slice(center.indexOf("function RequirementEditor"));
check(reviewModal.includes("useDutySyncModalAlert") && reviewModal.includes("{modalAlert.element}"), "review modal uses in-layer DutySync feedback");
check(reviewModal.includes("const [viewerOpen, setViewerOpen] = useState(false)") && reviewModal.includes("<PersonnelDocumentViewer") && reviewModal.includes("embedded"), "review modal opens the PDF viewer inside its existing modal layer");
check(reviewModal.includes("viewerOpen ? () => setViewerOpen(false) : onClose") && reviewModal.includes("onClose={() => setViewerOpen(false)}"), "embedded close returns to the still-functional review modal");
check(employeeControlModal.includes("useDutySyncModalAlert") && employeeControlModal.includes("{modalAlert.element}"), "employee control modal uses in-layer DutySync feedback");
check(credentialControlModal.includes("useDutySyncModalAlert") && credentialControlModal.includes("{modalAlert.element}"), "control certificate update uses in-layer DutySync feedback");
check(requirementEditor.includes("useDutySyncModalAlert") && requirementEditor.includes("{modalAlert.element}"), "requirement editor uses in-layer DutySync feedback");
check(credentialControlModal.includes("refreshed === false") && credentialControlModal.includes("Refresh Personnel File Control"), "post-submit refresh failure cannot misreport a successful upload as failed");
check(center.includes("setSelectedEmployee(null)") && center.includes("setTimeout(() => Alert.alert('Employee not available'"), "top-level employee-load alert waits until the employee modal is cleared");

check(viewer.includes("useSafeAreaInsets") && viewer.includes("calculatePersonnelDocumentViewerLayout"), "Personnel PDF viewer uses explicit tested Safe Area geometry");
check(viewer.includes("paddingTop: insets.top + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap") && viewer.includes("paddingBottom: insets.bottom + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap"), "Toolbar and footer controls apply top and bottom protected regions directly");
check(!viewer.includes("<SafeAreaView"), "Personnel viewer does not double-apply Safe Area insets");
check(viewer.includes("requestSequenceRef") && viewer.includes("requestSequenceRef.current !== requestSequence"), "close, reopen, and retry ignore stale preview completions");
check(viewer.includes("if (props.embedded)") && viewer.includes("<View style={styles.embedded}><ViewerSurface"), "embedded review keeps the existing no-nested-modal viewer path");
check(viewer.includes("Print.printAsync") && viewer.includes("Sharing.shareAsync"), "viewer preserves explicit print and share actions");
check(viewer.includes("finally {\n      setAction('');\n    }") && viewer.includes("visible={props.visible}"), "print/share completion cannot leave the viewer action surface stuck");

console.log(`DUTYSYNC PERSONNEL IOS MODAL ALERT REGRESSION: ${checks} checks passed`);
