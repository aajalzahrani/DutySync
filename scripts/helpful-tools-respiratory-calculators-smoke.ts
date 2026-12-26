import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateAaGradient,
  calculateArterialOxygenContent,
  calculateDrivingPressure,
  calculateOxygenationIndex,
  estimateInhaledNitricOxideSourceFlow,
  estimateMeanInspiratoryFlow,
  interpretAaGradient,
  interpretDrivingPressure,
  interpretOxygenationIndex,
} from '../app/helpfulTools/respiratoryCalculators';

const root = process.cwd();
let checks = 0;

function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  checks += 1;
  console.log(`PASS ${message}`);
}

function near(actual: number | null, expected: number, tolerance: number, message: string) {
  assert.notEqual(actual, null, `${message}: expected a numeric value`);
  assert.ok(Math.abs((actual as number) - expected) <= tolerance, `${message}: expected ${expected}, received ${actual}`);
  checks += 1;
  console.log(`PASS ${message}`);
}

const helpful = fs.readFileSync(path.join(root, 'app/HelpfulToolsScreen.tsx'), 'utf8');
const calcSource = fs.readFileSync(path.join(root, 'app/helpfulTools/respiratoryCalculators.ts'), 'utf8');

// iNO: VT is explicitly mL and Ti is seconds. VT/Ti is mean inspiratory flow estimate.
near(estimateMeanInspiratoryFlow(500, 1), 30, 1e-9, 'iNO mean inspiratory flow: 500 mL over 1 second = 30 L/min');
near(estimateMeanInspiratoryFlow(500, 0.8), 37.5, 1e-9, 'iNO mean inspiratory flow divides by inspiratory time');
check(estimateMeanInspiratoryFlow(500, 0) === null, 'iNO rejects zero inspiratory time');
near(estimateInhaledNitricOxideSourceFlow(30, 20, 800), 0.7692307692, 1e-8, 'iNO source-flow dilution equation matches 20 ppm from an 800 ppm cylinder');
check(estimateInhaledNitricOxideSourceFlow(30, 800, 800) === null, 'iNO rejects target dose at or above cylinder concentration');

// Driving pressure.
near(calculateDrivingPressure(28, 12), 16, 1e-9, 'Driving Pressure = plateau pressure - Total PEEP');
check(calculateDrivingPressure(8, 12) === null, 'Driving Pressure rejects plateau pressure below Total PEEP');
check(interpretDrivingPressure(16).tone === 'caution', 'Driving Pressure >15 uses cautious association language');
check(interpretDrivingPressure(15).body.includes('not a standalone safety target'), 'Driving Pressure <=15 is not labeled universally safe');

// A-a gradient: ABG calculation is independent of age; age is an optional room-air reference only.
const aa = calculateAaGradient({ ageYears: 40, fio2: 0.21, paco2: 40, pao2: 80, barometricPressure: 760 });
check(aa !== null, 'A-a Gradient returns a result for valid ABG inputs');
near(aa?.alveolarOxygen ?? null, 99.73, 0.01, 'A-a Gradient calculates PAO2 from the alveolar gas equation');
near(aa?.gradient ?? null, 19.73, 0.01, 'A-a Gradient subtracts PaO2 from PAO2');
near(aa?.expectedAgeGradient ?? null, 10.9, 1e-9, 'A-a Gradient optional room-air age reference = 2.5 + 0.21 x age');
const aaWithoutAge = calculateAaGradient({ fio2: 0.21, paco2: 40, pao2: 80, barometricPressure: 760 });
check(aaWithoutAge !== null && aaWithoutAge.expectedAgeGradient === null, 'A-a Gradient calculates normally when age is omitted');
near(aaWithoutAge?.gradient ?? null, 19.73, 0.01, 'A-a Gradient result does not depend on age');
check(interpretAaGradient(aa, 0.21, 760).title === 'Above age reference', 'A-a Gradient uses age reference only in room-air sea-level context');
check(interpretAaGradient(aa, 0.40, 760).title === 'Supplemental O2 · age reference hidden', 'A-a Gradient suppresses age interpretation on supplemental oxygen');
check(calculateAaGradient({ ageYears: 40, fio2: 1.2, paco2: 40, pao2: 80, barometricPressure: 760 }) === null, 'A-a Gradient rejects FiO2 above 1');

// Oxygenation Index.
near(calculateOxygenationIndex(0.6, 15, 80), 11.25, 1e-9, 'Oxygenation Index = FiO2 x MAP x 100 / PaO2');
check(interpretOxygenationIndex(11.25, 'adult').body.includes('does not apply a universal adult severity cutoff'), 'Adult OI avoids an unsupported universal severity cutoff');
check(interpretOxygenationIndex(11.25, 'pediatric').title.includes('mild/moderate'), 'Pediatric OI 4 to <16 maps to PALICC-2 mild/moderate band');
check(interpretOxygenationIndex(16, 'pediatric').title.includes('severe'), 'Pediatric OI >=16 maps to PALICC-2 severe band');

// Arterial oxygen content.
const cao2 = calculateArterialOxygenContent(12, 95, 80);
check(cao2 !== null, 'Arterial oxygen content returns a result for valid inputs');
near(cao2?.hemoglobinBound ?? null, 15.276, 0.001, 'CaO2 hemoglobin-bound component uses 1.34 mL O2/g Hb');
near(cao2?.dissolved ?? null, 0.248, 0.001, 'CaO2 dissolved component uses 0.0031 x PaO2');
near(cao2?.total ?? null, 15.524, 0.001, 'CaO2 total equals hemoglobin-bound plus dissolved oxygen');
check(calculateArterialOxygenContent(12, 101, 80) === null, 'CaO2 rejects SaO2 above 100%');

// UI and production-safety contracts.
for (const label of ['iNO', 'Driving Pressure', 'A-a Gradient', 'Oxygenation Index', 'O2 Content']) {
  check(helpful.includes(label), `Helpful Tools exposes ${label}`);
}
check(helpful.includes('title="iNO Flow Rate Estimation"'), 'iNO opens with the approved full title');
check(helpful.includes('label="Tidal volume" suffix="mL"'), 'iNO Tidal Volume input is explicitly in mL');
check(helpful.includes('Cylinder concentration'), 'iNO keeps cylinder concentration explicit and editable');
check(helpful.includes('Estimate only · Verify on delivery system'), 'iNO keeps a single concise device-verification safety cue');
check(calcSource.includes('PALICC-2'), 'Oxygenation Index calculator keeps PALICC-2 interpretation logic');
check(calcSource.includes('Content, not oxygen delivery'), 'CaO2 distinguishes oxygen content from tissue oxygen delivery');
check(helpful.includes('toolGroups') && helpful.includes("title: 'Ventilation'") && helpful.includes("title: 'Oxygenation'") && helpful.includes("title: 'Utilities'"), 'Helpful Tools keeps three compact production tool families');
check(helpful.includes('ClinicalStatus') && helpful.includes('SafetyStrip'), 'Clinical interpretation is rendered as compact operational status strips');
check(!helpful.includes('FormulaBand'), 'Helpful Tools removes formula showcase bands from the production UI');
check(!helpful.includes('ClinicalContextPanel'), 'Helpful Tools removes verbose clinical explanation panels');
check(!helpful.includes('EvidenceNote'), 'Helpful Tools removes evidence/showcase footnotes from calculator screens');
check(!helpful.includes('Evidence-informed bedside calculations'), 'Helpful Tools removes prototype-style explanatory hero copy');
check(!helpful.includes('Volumes, ventilation targets, mechanics'), 'Ventilation group has no descriptive paragraph');
check(!helpful.includes('Oxygen transfer, oxygenation severity'), 'Oxygenation group has no descriptive paragraph');
check(helpful.includes('subtitle="Calculators & utilities"') && helpful.includes('eyebrow="TOOLS"'), 'Helpful Tools hero copy is concise and production-oriented');
check(helpful.includes('Adult · No universal severity cutoff'), 'Adult OI keeps a concise evidence-safe status');
check(helpful.includes('label="Age (optional)"'), 'A-a age input is optional in the production UI');
check(helpful.includes("const [aaAge, setAaAge] = useState('');"), 'A-a age reference is not prefilled by default');
check(helpful.includes('aaShowsAgeReference'), 'A-a age reference visibility is explicitly gated');
check(calcSource.includes('2.5 + (0.21 * ageYears)'), 'A-a calculator uses the approved historical room-air age-reference estimate');
check(calcSource.includes('Supplemental O2 · age reference hidden'), 'A-a calculator explicitly suppresses age interpretation on supplemental oxygen');
check(helpful.includes('const activeGroup = group.tools.some((item) => item.key === section);'), 'Helpful Tools resolves the selected tool family inline');
check(helpful.includes('{activeGroup ? <View style={s.inlineToolBranch}>{activeTool}</View> : null}'), 'Selected tool content renders directly below its group box');
check(helpful.includes('inlineToolBranch'), 'Inline group expansion has a dedicated compact layout surface');

for (const existing of ['ibw', 'rr', 'tidal', 'rox', 'oxygen', 'medication', 'date', 'currency']) {
  check(helpful.includes(`'${existing}'`), `Existing Helpful Tools section remains available: ${existing}`);
}

const toolLabels = [...helpful.matchAll(/\{ key: '[^']+', label: '[^']+', icon: '[^']+' \}/g)];
check(toolLabels.length === 13, 'Helpful Tools keeps exactly 13 operational tool entries');
check((helpful.match(/<ToolCard/g) || []).length === 14, 'Helpful Tools keeps 14 calculator cards including two calendar directions');
check((helpful.match(/subtitle=/g) || []).length === 1, 'Only the page hero retains a short subtitle; calculator cards do not');

for (const forbidden of ['getDoc(', 'getDocs(', 'onSnapshot(', 'setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(', 'httpsCallable(']) {
  check(!helpful.includes(forbidden), `Helpful Tools screen adds no ${forbidden.replace('(', '')} data operation`);
  check(!calcSource.includes(forbidden), `Respiratory calculator module adds no ${forbidden.replace('(', '')} data operation`);
}

check(!helpful.includes('firestore'), 'Helpful Tools keeps no Firestore dependency');
check(!calcSource.includes('firebase'), 'Respiratory calculator module keeps no Firebase dependency');
check((helpful.match(/\bfetch\s*\(/g) || []).length === 1, 'Helpful Tools keeps the existing single currency-rate network fetch only');
check(!calcSource.includes('fetch('), 'Respiratory calculator module performs no network request');
check(!helpful.includes('setInterval(') && !calcSource.includes('setInterval('), 'Helpful Tools calculators add no polling timer');
check(helpful.includes('keyboardShouldPersistTaps="handled"'), 'Helpful Tools preserves keyboard-aware scrolling');
check(helpful.includes("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}"), 'Helpful Tools preserves cross-platform keyboard avoidance');

console.log(`Helpful Tools respiratory calculators smoke passed: ${checks} assertions.`);
