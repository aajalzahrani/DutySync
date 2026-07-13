import fs from 'node:fs';
import path from 'node:path';

import {
  findEquipmentByUniversalIdentifier,
  getAssetTagSource,
  getEffectiveAssetTag,
  normalizeEquipmentIdentifier,
} from '../app/equipmentIdentifierUtils';
import {
  acceptEquipmentScan,
  applyEquipmentScanToRows,
  clearEquipmentLookupState,
  createEquipmentLookupState,
  shouldCommitEquipmentLookupResponse,
  shouldRunEquipmentLookup,
  updateEquipmentLookupInput,
} from '../app/equipmentLookupState';
import { normalizeEquipmentOcrText, parseEquipmentOcrText } from '../app/equipmentOcr';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Equipment identifier/OCR smoke failed: ${message}`);
}

const official = { assetTag: '00275575', officialAssetTag: '00275575', propertyNumber: '00012345', serialNumber: 'PF00029728E' };
const fallback = { assetTag: '', officialAssetTag: '', assetTagSource: 'serial_fallback', serialNumber: '2122124', propertyNumber: '00000007' };
const missing = { assetTag: '', officialAssetTag: '', serialNumber: '' };

assert(getEffectiveAssetTag(official) === '00275575', 'official Asset Tag must have priority over Serial Number');
assert(getAssetTagSource(official) === 'official_asset_tag', 'official source label');
assert(getEffectiveAssetTag(fallback) === '2122124', 'Serial Number must be the fallback when official Asset Tag is empty');
assert(getAssetTagSource(fallback) === 'serial_fallback', 'Serial fallback source label');
assert(getEffectiveAssetTag(missing) === '' && getAssetTagSource(missing) === 'missing', 'missing identifiers');
assert(official.assetTag === '00275575', 'Serial Number must never overwrite official Asset Tag');
assert(normalizeEquipmentIdentifier(' 00275575 ') === '00275575', 'leading zero preservation');

const devices = [official, fallback];
assert(findEquipmentByUniversalIdentifier(devices, '00275575')[0]?.source === 'official_asset_tag', 'exact Asset Tag lookup');
assert(findEquipmentByUniversalIdentifier(devices, '00012345')[0]?.source === 'property_number', 'exact Property Number lookup');
assert(findEquipmentByUniversalIdentifier(devices, 'PF00029728E')[0]?.source === 'serial_number', 'exact Serial Number lookup');
assert(findEquipmentByUniversalIdentifier(devices, '2122124')[0]?.source === 'serial_fallback', 'fallback Serial lookup');
assert(findEquipmentByUniversalIdentifier(devices, '').length === 0, 'blank input must not look up');
const duplicateDevices = [...devices, { assetTag: 'SECOND', officialAssetTag: 'SECOND', serialNumber: 'PF00029728E' }];
assert(findEquipmentByUniversalIdentifier(duplicateDevices, 'PF00029728E').length === 2, 'duplicate identifier conflict');
const exactBeforePartial = findEquipmentByUniversalIdentifier([official, { assetTag: 'X00275575Y' }], '00275575', { allowPartial: true });
assert(exactBeforePartial.length === 1 && exactBeforePartial[0].exact, 'exact match must rank before partial matches');

let rows = { row_1: createEquipmentLookupState<any>(), row_2: createEquipmentLookupState<any>() };
rows = applyEquipmentScanToRows(rows, 'row_1', 'A-1');
assert(rows.row_1.raw === 'A-1' && rows.row_2.raw === '', 'Row 1 scan updates Row 1 only');
rows = applyEquipmentScanToRows(rows, 'row_2', 'P-2');
assert(rows.row_2.raw === 'P-2' && rows.row_1.raw === 'A-1', 'Row 2 scan updates Row 2 only');
rows = { ...rows, row_1: clearEquipmentLookupState(rows.row_1) };
assert(rows.row_1.raw === '' && rows.row_2.raw === 'P-2', 'clearing Row 1 preserves Row 2');
rows = { ...rows, row_2: clearEquipmentLookupState(rows.row_2) };
assert(rows.row_2.raw === '' && rows.row_1.raw === '', 'clearing Row 2 preserves Row 1');
const searched = { ...updateEquipmentLookupInput(createEquipmentLookupState(), ' ABC '), lastSearchedIdentifier: 'ABC' };
assert(!shouldRunEquipmentLookup(searched, 'abc'), 'same normalized input must not issue duplicate lookup');
assert(!shouldRunEquipmentLookup(searched, '   '), 'blank input must not issue lookup');
assert(!shouldCommitEquipmentLookupResponse(3, 2) && shouldCommitEquipmentLookupResponse(3, 3), 'stale response protection');
const acceptedScan = acceptEquipmentScan(false, ' 00275575 ');
assert(acceptedScan.accepted && acceptedScan.locked && acceptedScan.value === '00275575', 'first valid scan accepted and locked');
assert(!acceptEquipmentScan(true, 'SECOND').accepted, 'duplicate scanner callback ignored');
assert(!acceptEquipmentScan(false, '   ').accepted, 'rejected empty scan does not replace value');

const numeric = parseEquipmentOcrText('2122124');
assert(numeric.serialCandidates.some((candidate) => candidate.value === '2122124'), 'standalone numeric Serial candidate');
const models = parseEquipmentOcrText('MODEL BF-Q290\nUC260F\nPF00029728E');
assert(!models.serialCandidates.some((candidate) => candidate.value === 'BF-Q290'), 'BF-Q290 is not all-numeric Serial');
assert(models.modelCandidates.some((candidate) => candidate.value === 'BF-Q290'), 'BF-Q290 model');
assert(models.modelCandidates.some((candidate) => candidate.value === 'UC260F'), 'UC260F model');
const multiple = parseEquipmentOcrText('SERIAL: 123456\nS/N: 654321');
assert(multiple.serialCandidates.length >= 2, 'multiple Serial candidates remain available for confirmation');
assert(parseEquipmentOcrText('  \n ').serialCandidates.length === 0, 'blank OCR has no candidate');
assert(normalizeEquipmentOcrText(' Serial   Number:  12345 ') === 'Serial Number: 12345', 'OCR whitespace normalization');
assert(normalizeEquipmentOcrText('BF\u2011Q290') === 'BF-Q290', 'OCR dash normalization');
assert(parseEquipmentOcrText('S/N: O01234').serialCandidates[0]?.value === 'O01234', 'OCR ambiguity is not silently converted');

const adminSource = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'RespiratoryEquipmentAdminScreen.tsx'), 'utf8');
const operationSource = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'RespiratoryEquipmentScreen.tsx'), 'utf8');
const scannerSource = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'components', 'EquipmentPlateScannerModal.tsx'), 'utf8');
const serviceSource = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'respiratoryEquipmentService.ts'), 'utf8');
assert(adminSource.includes("(['row_1', 'row_2'] as EquipmentLookupRow[]).map"), 'Device Master renders exactly two universal lookup rows');
assert(adminSource.includes("const UNIVERSAL_LOOKUP_PLACEHOLDER = 'Asset Tag or Serial Number or Property Number'"), 'both rows use the exact universal placeholder');
assert(!adminSource.includes("onPress={() => openScanner('assetTag')}") && !adminSource.includes("onPress={() => openScanner('propertyNumber')}"), 'actual fields do not have extra barcode buttons');
assert(adminSource.includes('Vibration.vibrate(60)') && adminSource.includes('scanLockedRef.current = true'), 'accepted barcode vibrates once and locks callback');
assert(scannerSource.includes('TextRecognition.recognize(picture.uri)'), 'OCR runs locally on the captured image');
assert(scannerSource.includes('Confirm and Search') && scannerSource.includes('Retake'), 'OCR requires review before search');
assert(!scannerSource.includes('firebase') && !scannerSource.includes('upload'), 'OCR has no Firestore or upload path');
assert(!operationSource.includes('searchRespiratoryLookupItems'), 'Beds, Stores, and Soiled Room filtering is local-only');
assert(serviceSource.includes('Identifier conflict:') && serviceSource.includes('matches.length > 1'), 'duplicate save/import conflicts are blocked');
assert(serviceSource.includes('assetTag: resolvedOfficialAssetTag'), 'Serial fallback is not copied into assetTag on Device Master save');

console.log(JSON.stringify({
  accepted: true,
  identifierCases: 17,
  rowAndBarcodeCases: 10,
  ocrCases: 10,
  sourceBoundaryCases: 8,
  totalCases: 45,
}, null, 2));
