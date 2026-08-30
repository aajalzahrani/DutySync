import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  DocumentData,
  DocumentSnapshot,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  startAfter,
  startAt,
  endAt,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { setDoc, writeBatch } from './viewAs/guardedFirestore';
import {
  EquipmentIdentifierMatch,
  findEquipmentByUniversalIdentifier,
  getAssetTagSource,
  getEffectiveAssetTag,
  getOfficialAssetTag,
  normalizeEquipmentIdentifier,
} from './equipmentIdentifierUtils';

export type RespiratoryEquipmentRole = 'owner' | 'operation' | 'line_manager' | 'supervisor' | 'employee' | 'orientee';

export type RespiratoryLookupKind = 'deviceTypes' | 'statuses' | 'locations' | 'soiledRooms' | 'stores';

export type RespiratoryLookupItem = {
  id: string;
  label: string;
  active?: boolean;
  sortOrder?: number;
  requiresLocation?: boolean;
  requiresSoiledRoom?: boolean;
  targetType?: 'store' | 'location' | 'soiledRoom' | 'none';
  category?: string;
  hospitalUnit?: string;
  floor?: string;
  ward?: string;
  bed?: string;
  notes?: string;
  searchKey?: string;
  searchTokens?: string[];
};

export type RespiratoryDevice = {
  // documentId is the internal Firestore identity. assetTag/officialAssetTag remain hospital-issued fields.
  // When the official tag is missing, serialNumber is used only as the fallback lookup identifier.
  assetTag: string;
  assetTagNormalized: string;
  documentId?: string;
  officialAssetTag?: string;
  effectiveAssetTag?: string;
  assetTagSource?: 'official' | 'official_asset_tag' | 'serial_fallback' | 'missing';
  propertyNumber?: string;
  propertyNumberNormalized?: string;
  scanKeys?: string[];
  deviceTypeId?: string;
  deviceTypeName?: string;
  serialNumber?: string;
  serialNumberNormalized?: string;
  model?: string;
  manufacturer?: string;
  description?: string;
  statusId?: string | null;
  statusName?: string;
  locationId?: string | null;
  locationName?: string;
  soiledRoomId?: string | null;
  soiledRoomName?: string;
  storeId?: string | null;
  storeName?: string;
  locationType?: 'store' | 'location' | 'soiledRoom' | 'none' | '';
  currentCycleId?: string | null;
  cycleStatus?: 'open' | 'closed' | 'none' | string;
  cycleStartedAt?: any;
  cycleClosedAt?: any;
  lastClosedCycleId?: string | null;
  notes?: string;
  active?: boolean;
  searchKey?: string;
  searchTokens?: string[];
  updatedAt?: any;
  createdAt?: any;
};

export type RespiratoryLog = {
  id: string;
  assetTag: string;
  action: string;
  cycleId?: string | null;
  cycleEvent?: string;
  before?: any;
  after?: any;
  changedAt?: any;
  changedByName?: string;
  changedByEmployeeId?: string;
  note?: string;
};

export type RespiratoryImportPreview = {
  fileName: string;
  mode: 'template' | 'legacy' | 'device_types';
  devices: RespiratoryDevice[];
  deviceTypes: RespiratoryLookupItem[];
  statuses: RespiratoryLookupItem[];
  locations: RespiratoryLookupItem[];
  soiledRooms: RespiratoryLookupItem[];
  stores: RespiratoryLookupItem[];
  errors: string[];
  warnings: string[];
};

export type RespiratorySearchPage = {
  rows: RespiratoryDevice[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  exactMatch?: boolean;
};

export type RespiratoryLookupSearchPage = {
  rows: RespiratoryLookupItem[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
};

export type RespiratoryDeviceLookupResult = {
  identifier: string;
  matches: EquipmentIdentifierMatch<RespiratoryDevice>[];
  authoritativeRead: boolean;
};

export type RespiratoryReadinessRow = {
  deviceTypeId: string;
  deviceTypeName: string;
  total: number;
  available: number;
  inUse: number;
  soiledCleaning: number;
  maintenance: number;
  missing: number;
};

const DEVICE_COLLECTION = 'respiratoryDevices';
const LOG_COLLECTION = 'respiratoryDeviceLogs';

const LOOKUP_COLLECTIONS: Record<RespiratoryLookupKind, string> = {
  deviceTypes: 'respiratoryEquipmentDeviceTypes',
  statuses: 'respiratoryEquipmentStatuses',
  locations: 'respiratoryEquipmentLocations',
  soiledRooms: 'respiratoryEquipmentSoiledRooms',
  stores: 'respiratoryEquipmentStores',
};

export const DEFAULT_RESPIRATORY_STATUSES: RespiratoryLookupItem[] = [
  { id: 'available', label: 'Available', active: true, sortOrder: 10, requiresLocation: false, requiresSoiledRoom: false, targetType: 'store' },
  { id: 'in-use', label: 'In Use', active: true, sortOrder: 20, requiresLocation: true, requiresSoiledRoom: false, targetType: 'location' },
  { id: 'in-cleaning', label: 'In Cleaning', active: true, sortOrder: 30, requiresLocation: false, requiresSoiledRoom: true, targetType: 'soiledRoom' },
  { id: 'in-soiled-room', label: 'In Soiled Room', active: true, sortOrder: 40, requiresLocation: false, requiresSoiledRoom: true, targetType: 'soiledRoom' },
  { id: 'maintenance', label: 'Maintenance', active: true, sortOrder: 50, requiresLocation: false, requiresSoiledRoom: false, targetType: 'store' },
  { id: 'missing', label: 'Missing', active: true, sortOrder: 60, requiresLocation: false, requiresSoiledRoom: false, targetType: 'none' },
];

function normalizeStatusKey(value?: any) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function isAvailableStatus(value?: any) {
  const key = normalizeStatusKey(value);
  return key === 'available';
}

function isRetiredStatus(device: Partial<RespiratoryDevice>) {
  return normalizeStatusKey(device.statusId || device.statusName) === 'retired';
}

function makeCycleId(assetTag: string) {
  return `${normalizeAssetTag(assetTag)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function respiratoryRoleKey(role?: string): RespiratoryEquipmentRole {
  const value = String(role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (['owner', 'own', 'admin'].includes(value)) return 'owner';
  if (['operation', 'operations', 'ops', 'operator'].includes(value)) return 'operation';
  if (['line_manager', 'linemanager', 'line_manger', 'manager', 'lm'].includes(value)) return 'line_manager';
  if (['supervisor', 'sup', 'shift_supervisor'].includes(value)) return 'supervisor';
  if (['orientee', 'trainee', 'student'].includes(value)) return 'orientee';
  return 'employee';
}

export function canManageRespiratoryEquipment(role?: string) {
  return ['owner', 'operation'].includes(respiratoryRoleKey(role));
}

export function canUpdateRespiratoryEquipment(role?: string) {
  return ['owner', 'operation', 'line_manager', 'supervisor', 'employee'].includes(respiratoryRoleKey(role));
}

export function canViewRespiratoryEquipment(role?: string) {
  return ['owner', 'operation', 'line_manager', 'supervisor', 'employee', 'orientee'].includes(respiratoryRoleKey(role));
}

export function normalizeAssetTag(value?: any) {
  return normalizeEquipmentIdentifier(value);
}

function makeScanKeys(assetTag?: any, propertyNumber?: any, serialNumber?: any, officialAssetTag?: any, effectiveAssetTag?: any) {
  const keys = new Set<string>();
  [assetTag, propertyNumber, serialNumber, officialAssetTag, effectiveAssetTag]
    .map(normalizeAssetTag)
    .filter(Boolean)
    .forEach((value) => keys.add(value));
  return Array.from(keys);
}

export function resolveRespiratoryOfficialAssetTag(device?: Partial<RespiratoryDevice> | null) {
  return getOfficialAssetTag(device);
}

export function resolveRespiratoryEffectiveAssetTag(device?: Partial<RespiratoryDevice> | null) {
  return getEffectiveAssetTag(device);
}

export function getRespiratoryDocumentId(device?: Partial<RespiratoryDevice> | null) {
  return cleanText(device?.documentId || device?.assetTag);
}

function hydrateRespiratoryDeviceIdentity(device: RespiratoryDevice, documentId: string): RespiratoryDevice {
  const storedAssetTag = normalizeAssetTag(device.assetTag);
  const officialAssetTag = resolveRespiratoryOfficialAssetTag(device);
  const serialNumberNormalized = normalizeAssetTag(device.serialNumberNormalized || device.serialNumber);
  const effectiveAssetTag = officialAssetTag || serialNumberNormalized;
  const assetTagSource = getAssetTagSource({ ...device, officialAssetTag, serialNumber: serialNumberNormalized });
  return {
    ...device,
    assetTag: storedAssetTag,
    assetTagNormalized: normalizeAssetTag(device.assetTagNormalized || storedAssetTag),
    documentId,
    officialAssetTag,
    effectiveAssetTag,
    assetTagSource,
    serialNumberNormalized,
  };
}

function cleanText(value?: any) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function makeLookupId(value?: any) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

function makeSearchKey(device: Partial<RespiratoryDevice>) {
  return [
    device.assetTag,
    device.assetTagNormalized,
    device.officialAssetTag,
    device.effectiveAssetTag,
    device.propertyNumber,
    device.propertyNumberNormalized,
    device.deviceTypeName,
    device.serialNumber,
    device.serialNumberNormalized,
    device.model,
    device.manufacturer,
    device.description,
    device.statusName,
    device.locationName,
    device.soiledRoomName,
    device.storeName,
    device.locationType,
  ].map((x) => cleanText(x).toLowerCase()).filter(Boolean).join(' ');
}


function normalizeSearchText(value?: any) {
  return cleanText(value).toLowerCase();
}

function makeLookupSearchKey(item: Partial<RespiratoryLookupItem>) {
  return [
    item.label,
    item.category,
    item.hospitalUnit,
    item.floor,
    item.ward,
    item.bed,
    item.notes,
  ].map(normalizeSearchText).filter(Boolean).join(' ');
}

function makeSearchTokens(value?: any) {
  const normalized = normalizeSearchText(value);
  const tokens = new Set<string>();
  if (!normalized) return [];
  tokens.add(normalized);
  normalized
    .split(/[^a-z0-9]+/g)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
    .forEach((token) => {
      tokens.add(token);
      const numericParts = token.match(/\d{2,}/g) || [];
      numericParts.forEach((part) => tokens.add(part));
    });
  const numericAnywhere = normalized.match(/\d{2,}/g) || [];
  numericAnywhere.forEach((part) => tokens.add(part));
  return Array.from(tokens).slice(0, 80);
}

function makeLookupTokens(item: Partial<RespiratoryLookupItem>) {
  const values = [item.label, item.category, item.hospitalUnit, item.floor, item.ward, item.bed, item.notes];
  const tokens = new Set<string>();
  values.forEach((value) => makeSearchTokens(value).forEach((token) => tokens.add(token)));
  makeSearchTokens(makeLookupSearchKey(item)).forEach((token) => tokens.add(token));
  return Array.from(tokens).slice(0, 120);
}

function makeDeviceSearchTokens(device: Partial<RespiratoryDevice>) {
  const values = [
    device.assetTag,
    device.assetTagNormalized,
    device.officialAssetTag,
    device.effectiveAssetTag,
    device.propertyNumber,
    device.propertyNumberNormalized,
    device.deviceTypeName,
    device.model,
    device.serialNumber,
    device.serialNumberNormalized,
    device.manufacturer,
    device.description,
    device.statusName,
    device.locationName,
    device.soiledRoomName,
    device.storeName,
  ];
  const tokens = new Set<string>();
  values.forEach((value) => makeSearchTokens(value).forEach((token) => tokens.add(token)));
  makeSearchTokens(makeSearchKey(device)).forEach((token) => tokens.add(token));
  return Array.from(tokens).slice(0, 160);
}

function pickDeviceSearchToken(searchText: string) {
  const raw = normalizeSearchText(searchText).slice(0, 80);
  const parts = raw
    .split(/[^a-z0-9]+/g)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
    .sort((a, b) => b.length - a.length);
  return raw.length >= 2 && raw.length <= 80 ? raw : (parts[0] || '');
}

function deviceMatchesSearch(device: RespiratoryDevice, raw: string, token: string) {
  const key = makeSearchKey(device);
  const tokens = Array.isArray(device.searchTokens) && device.searchTokens.length
    ? device.searchTokens
    : makeDeviceSearchTokens(device);
  return key.includes(raw) || tokens.includes(raw) || tokens.includes(token);
}

function lookupPageFromDocs(docs: QueryDocumentSnapshot<DocumentData>[], maxRows: number): RespiratoryLookupSearchPage {
  const pageDocs = docs.slice(0, maxRows);
  return {
    rows: pageDocs.map((d) => ({ id: d.id, ...(d.data() as RespiratoryLookupItem) })).filter((row) => row.active !== false),
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : null,
    hasMore: docs.length > maxRows,
  };
}

function colRef(kind: RespiratoryLookupKind) {
  return collection(db, LOOKUP_COLLECTIONS[kind]);
}

function normalizeStatusLookupRows(rows: RespiratoryLookupItem[]) {
  const defaults = DEFAULT_RESPIRATORY_STATUSES.map((status) => ({ ...status }));
  const byId = new Map(defaults.map((status) => [status.id, status]));
  rows.forEach((row) => {
    const label = cleanText(row.label);
    const normalizedLabel = normalizeLegacyStatus(label);
    const defaultMatch = defaults.find((status) => status.label.toLowerCase() === normalizedLabel.toLowerCase());
    if (label.toLowerCase() === 'soiled' || row.id === 'soiled') return;
    if (defaultMatch) {
      byId.set(defaultMatch.id, { ...defaultMatch, active: row.active !== false, notes: row.notes });
      return;
    }
    byId.set(row.id || makeLookupId(label), { ...row, label: normalizedLabel || label, active: row.active !== false });
  });
  return Array.from(byId.values()).sort((a, b) => Number(a.sortOrder || 999) - Number(b.sortOrder || 999));
}

export async function loadRespiratoryLookups() {
  const [deviceTypesSnap, statusesSnap, locationsSnap, soiledRoomsSnap, storesSnap] = await Promise.all([
    getDocs(query(colRef('deviceTypes'), orderBy('sortOrder'), limit(200))),
    getDocs(query(colRef('statuses'), orderBy('sortOrder'), limit(200))),
    getDocs(query(colRef('locations'), orderBy('sortOrder'), limit(200))),
    getDocs(query(colRef('soiledRooms'), orderBy('sortOrder'), limit(200))),
    getDocs(query(colRef('stores'), orderBy('sortOrder'), limit(200))),
  ]);

  const mapRows = (snap: any) => snap.docs
    .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
    .filter((row: any) => row.active !== false && row.label);

  const statusRows = mapRows(statusesSnap) as RespiratoryLookupItem[];
  return {
    deviceTypes: mapRows(deviceTypesSnap) as RespiratoryLookupItem[],
    statuses: normalizeStatusLookupRows(statusRows),
    locations: mapRows(locationsSnap) as RespiratoryLookupItem[],
    soiledRooms: mapRows(soiledRoomsSnap) as RespiratoryLookupItem[],
    stores: mapRows(storesSnap) as RespiratoryLookupItem[],
  };
}

export async function searchRespiratoryLookupItems(kind: RespiratoryLookupKind, searchText: string, maxRows = 25): Promise<RespiratoryLookupSearchPage> {
  const raw = normalizeSearchText(searchText);
  if (raw.length < 2) return { rows: [], cursor: null, hasMore: false };
  const parts = raw.split(/[^a-z0-9]+/g).filter((part) => part.length >= 2);
  const token = (parts.find((part) => /\d/.test(part)) || parts[0] || raw).slice(0, 80);
  const snap = await getDocs(query(
    colRef(kind),
    where('active', '==', true),
    where('searchTokens', 'array-contains', token),
    limit(maxRows + 1),
  ));
  const page = lookupPageFromDocs(snap.docs, maxRows);
  const filtered = page.rows.filter((row) => makeLookupSearchKey(row).includes(raw) || (row.searchKey || '').includes(raw) || makeLookupTokens(row).includes(raw) || makeLookupTokens(row).includes(token));
  return { ...page, rows: filtered.slice(0, maxRows), hasMore: page.hasMore };
}

export async function getRespiratoryDevice(assetTagOrPropertyOrSerial: string) {
  const result = await lookupRespiratoryDevices(assetTagOrPropertyOrSerial);
  if (result.matches.length > 1) {
    throw new Error(`Multiple active devices use ${result.identifier}. Select the correct record before continuing.`);
  }
  return result.matches[0]?.device || null;
}

export async function getRespiratoryDeviceByDocumentId(documentId: string) {
  const key = cleanText(documentId);
  if (!key) return null;
  const snap = await getDoc(doc(db, DEVICE_COLLECTION, key));
  if (!snap.exists()) return null;
  const data = snap.data() as RespiratoryDevice;
  if (data.active === false || isRetiredStatus(data)) return null;
  return hydrateRespiratoryDeviceIdentity(data, snap.id);
}

export async function lookupRespiratoryDevices(
  assetTagOrPropertyOrSerial: string,
  localDevices: readonly RespiratoryDevice[] = [],
): Promise<RespiratoryDeviceLookupResult> {
  const normalized = normalizeAssetTag(assetTagOrPropertyOrSerial);
  if (!normalized) return { identifier: '', matches: [], authoritativeRead: false };

  const localMatches = findEquipmentByUniversalIdentifier(localDevices, normalized);
  if (localMatches.length) return { identifier: normalized, matches: localMatches, authoritativeRead: false };

  const directSnap = await getDoc(doc(db, DEVICE_COLLECTION, normalized));
  const byScanKey = await getDocs(query(
    collection(db, DEVICE_COLLECTION),
    where('scanKeys', 'array-contains', normalized),
    limit(3),
  ));
  const devices = new Map<string, RespiratoryDevice>();
  if (directSnap.exists() && (directSnap.data() as RespiratoryDevice).active !== false) {
    devices.set(directSnap.id, hydrateRespiratoryDeviceIdentity(directSnap.data() as RespiratoryDevice, directSnap.id));
  }
  byScanKey.docs.forEach((snapshot) => {
    const data = snapshot.data() as RespiratoryDevice;
    if (data.active !== false) devices.set(snapshot.id, hydrateRespiratoryDeviceIdentity(data, snapshot.id));
  });
  const exactMatches = findEquipmentByUniversalIdentifier(Array.from(devices.values()), normalized);
  if (exactMatches.length) return { identifier: normalized, matches: exactMatches, authoritativeRead: true };

  // Temporary legacy fallback: older records may have the serial in searchTokens but not yet in scanKeys.
  const legacyToken = normalizeSearchText(assetTagOrPropertyOrSerial);
  if (!legacyToken) return { identifier: normalized, matches: [], authoritativeRead: true };
  const byLegacySerial = await getDocs(query(
    collection(db, DEVICE_COLLECTION),
    where('searchTokens', 'array-contains', legacyToken),
    limit(5),
  ));
  byLegacySerial.docs.forEach((d) => {
    const data = d.data() as RespiratoryDevice;
    if (data.active !== false && normalizeAssetTag(data.serialNumberNormalized || data.serialNumber) === normalized) {
      devices.set(d.id, hydrateRespiratoryDeviceIdentity(data, d.id));
    }
  });
  return {
    identifier: normalized,
    matches: findEquipmentByUniversalIdentifier(Array.from(devices.values()), normalized),
    authoritativeRead: true,
  };
}

function docsToDevices(docs: QueryDocumentSnapshot<DocumentData>[]) {
  return docs.map((d) => hydrateRespiratoryDeviceIdentity(d.data() as RespiratoryDevice, d.id));
}

function pageFromDocs(docs: QueryDocumentSnapshot<DocumentData>[], maxRows: number): RespiratorySearchPage {
  const pageDocs = docs.slice(0, maxRows);
  return {
    rows: docsToDevices(pageDocs),
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : null,
    hasMore: docs.length > maxRows,
  };
}

function looksLikeDeviceIdentifier(value: string) {
  const normalized = normalizeAssetTag(value);
  return normalized.length >= 4 && /\d/.test(normalized) && /^[A-Z0-9._/-]+$/.test(normalized);
}

export async function searchRespiratoryDevices(searchText: string, maxRows = 25): Promise<RespiratorySearchPage> {
  const raw = cleanText(searchText);
  if (!raw) return { rows: [], cursor: null, hasMore: false };

  if (looksLikeDeviceIdentifier(raw)) {
    const exact = await getRespiratoryDevice(raw);
    if (exact) return { rows: [exact], cursor: null, hasMore: false, exactMatch: true };
  }

  const normalizedRaw = normalizeSearchText(raw);
  const token = pickDeviceSearchToken(raw);
  if (!token) return { rows: [], cursor: null, hasMore: false };

  const snap = await getDocs(query(
    collection(db, DEVICE_COLLECTION),
    where('searchTokens', 'array-contains', token),
    limit(maxRows + 1),
  ));

  const pageDocs = snap.docs.slice(0, maxRows);
  const rows = docsToDevices(pageDocs)
    .filter((device) => device.active !== false)
    .filter((device) => deviceMatchesSearch(device, normalizedRaw, token));

  return {
    rows,
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : null,
    hasMore: snap.docs.length > maxRows,
  };
}

export async function loadMoreRespiratoryDevices(searchText: string, cursor: QueryDocumentSnapshot<DocumentData> | null, maxRows = 25): Promise<RespiratorySearchPage> {
  const raw = cleanText(searchText);
  if (!raw || !cursor) return { rows: [], cursor: null, hasMore: false };

  const normalizedRaw = normalizeSearchText(raw);
  const token = pickDeviceSearchToken(raw);
  if (!token) return { rows: [], cursor: null, hasMore: false };

  const snap = await getDocs(query(
    collection(db, DEVICE_COLLECTION),
    where('searchTokens', 'array-contains', token),
    startAfter(cursor),
    limit(maxRows + 1),
  ));

  const pageDocs = snap.docs.slice(0, maxRows);
  const rows = docsToDevices(pageDocs)
    .filter((device) => device.active !== false)
    .filter((device) => deviceMatchesSearch(device, normalizedRaw, token));

  return {
    rows,
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : null,
    hasMore: snap.docs.length > maxRows,
  };
}

export async function loadRespiratoryReportPage(maxRows = 25, cursor: QueryDocumentSnapshot<DocumentData> | null = null): Promise<RespiratorySearchPage> {
  const reportQuery = cursor
    ? query(
        collection(db, DEVICE_COLLECTION),
        where('active', '==', true),
        orderBy('updatedAt', 'desc'),
        startAfter(cursor),
        limit(maxRows + 1),
      )
    : query(
        collection(db, DEVICE_COLLECTION),
        where('active', '==', true),
        orderBy('updatedAt', 'desc'),
        limit(maxRows + 1),
      );

  const snap = await getDocs(reportQuery);
  const rawPageDocs = snap.docs.slice(0, maxRows);
  const visibleDocs = rawPageDocs.filter((d) => !isRetiredStatus(d.data() as RespiratoryDevice));
  return {
    rows: docsToDevices(visibleDocs),
    cursor: rawPageDocs.length ? rawPageDocs[rawPageDocs.length - 1] : null,
    hasMore: snap.docs.length > maxRows,
  };
}

export async function loadRespiratoryReport(maxRows = 200) {
  const page = await loadRespiratoryReportPage(maxRows, null);
  return page.rows;
}
export type RespiratoryReadinessStatusGroup = 'available' | 'in-use' | 'soiled-cleaning' | 'maintenance' | 'missing';

export async function loadRespiratoryReadinessDevices(deviceTypeId: string, statusGroup: RespiratoryReadinessStatusGroup, maxRows = 25, cursor: QueryDocumentSnapshot<DocumentData> | null = null): Promise<RespiratorySearchPage> {
  const statusMap: Record<RespiratoryReadinessStatusGroup, string[]> = {
    available: ['available'],
    'in-use': ['in-use'],
    'soiled-cleaning': ['in-cleaning', 'in-soiled-room'],
    maintenance: ['maintenance'],
    missing: ['missing'],
  };
  const statuses = statusMap[statusGroup] || [];
  const statusConstraint = statuses.length > 1 ? where('statusId', 'in', statuses) : where('statusId', '==', statuses[0] || '');
  const base = cursor
    ? query(
        collection(db, DEVICE_COLLECTION),
        where('active', '==', true),
        where('deviceTypeId', '==', deviceTypeId),
        statusConstraint,
        orderBy('updatedAt', 'desc'),
        startAfter(cursor),
        limit(maxRows + 1),
      )
    : query(
        collection(db, DEVICE_COLLECTION),
        where('active', '==', true),
        where('deviceTypeId', '==', deviceTypeId),
        statusConstraint,
        orderBy('updatedAt', 'desc'),
        limit(maxRows + 1),
      );
  const snap = await getDocs(base);
  const page = pageFromDocs(snap.docs, maxRows);
  return { ...page, rows: page.rows.filter((device) => !isRetiredStatus(device)) };
}


export async function loadRespiratoryReadiness(maxPages = 20): Promise<RespiratoryReadinessRow[]> {
  const counts = new Map<string, RespiratoryReadinessRow>();
  const deviceTypeOrderPromise = getDocs(query(colRef('deviceTypes'), orderBy('sortOrder'), limit(200))).catch((error) => {
    console.log('Respiratory readiness device-type order lookup failed:', error);
    return null;
  });
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let guard = 0;

  do {
    const readinessQuery = cursor
      ? query(
          collection(db, DEVICE_COLLECTION),
          where('active', '==', true),
          orderBy('updatedAt', 'desc'),
          startAfter(cursor),
          limit(450),
        )
      : query(
          collection(db, DEVICE_COLLECTION),
          where('active', '==', true),
          orderBy('updatedAt', 'desc'),
          limit(450),
        );

    const snap = await getDocs(readinessQuery);
    snap.docs.forEach((docSnap) => {
      const device = docSnap.data() as RespiratoryDevice;
      if (device.active === false || isRetiredStatus(device)) return;
      const deviceTypeName = cleanText(device.deviceTypeName) || 'Unassigned Device Type';
      const deviceTypeId = device.deviceTypeId || makeLookupId(deviceTypeName) || 'unassigned';
      const row = counts.get(deviceTypeId) || {
        deviceTypeId,
        deviceTypeName,
        total: 0,
        available: 0,
        inUse: 0,
        soiledCleaning: 0,
        maintenance: 0,
        missing: 0,
      };
      const statusKey = normalizeStatusKey(device.statusId || device.statusName);
      row.total += 1;
      if (statusKey === 'available') row.available += 1;
      else if (statusKey === 'in-use') row.inUse += 1;
      else if (statusKey === 'in-cleaning' || statusKey === 'in-soiled-room') row.soiledCleaning += 1;
      else if (statusKey === 'maintenance') row.maintenance += 1;
      else if (statusKey === 'missing') row.missing += 1;
      counts.set(deviceTypeId, row);
    });

    cursor = snap.docs.length ? snap.docs[snap.docs.length - 1] : null;
    guard += 1;
    if (snap.docs.length < 450 || !cursor || guard >= maxPages) break;
  } while (true);

  const deviceTypeOrderSnap = await deviceTypeOrderPromise;
  const sortOrderById = new Map<string, number>();
  const sortOrderByName = new Map<string, number>();
  const canonicalNameById = new Map<string, string>();
  const canonicalNameByLegacyName = new Map<string, string>();

  deviceTypeOrderSnap?.docs.forEach((docSnap) => {
    const lookup = docSnap.data() as RespiratoryLookupItem;
    const lookupId = cleanText(lookup.id) || docSnap.id;
    const lookupLabel = cleanText(lookup.label);
    const lookupName = lookupLabel.toLocaleLowerCase();
    const sortOrder = Number(lookup.sortOrder);
    if (lookupId && lookupLabel) canonicalNameById.set(lookupId, lookupLabel);
    if (lookupName && lookupLabel) canonicalNameByLegacyName.set(lookupName, lookupLabel);
    if (!Number.isFinite(sortOrder)) return;
    if (lookupId) sortOrderById.set(lookupId, sortOrder);
    if (lookupName) sortOrderByName.set(lookupName, sortOrder);
  });

  const readinessRows = Array.from(counts.values()).map((row) => {
    const legacyNameKey = cleanText(row.deviceTypeName).toLocaleLowerCase();
    const canonicalName = canonicalNameById.get(row.deviceTypeId)
      ?? canonicalNameByLegacyName.get(legacyNameKey)
      ?? row.deviceTypeName;
    return canonicalName === row.deviceTypeName ? row : { ...row, deviceTypeName: canonicalName };
  });

  const readinessSortOrder = (row: RespiratoryReadinessRow) =>
    sortOrderById.get(row.deviceTypeId)
    ?? sortOrderByName.get(cleanText(row.deviceTypeName).toLocaleLowerCase())
    ?? Number.MAX_SAFE_INTEGER;

  return readinessRows.sort((a, b) => {
    const orderDifference = readinessSortOrder(a) - readinessSortOrder(b);
    if (orderDifference !== 0) return orderDifference;
    return a.deviceTypeName.localeCompare(b.deviceTypeName);
  });
}

export async function exportRespiratoryReportExcel() {
  const workbook = XLSX.utils.book_new();
  const rows: any[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let guard = 0;
  do {
    const page = await loadRespiratoryReportPage(450, cursor);
    page.rows.filter((device) => !isRetiredStatus(device)).forEach((device) => rows.push({
      'Asset Tag': device.assetTag,
      'KFMC Property Number': device.propertyNumber || '',
      'Device Name': [device.deviceTypeName, device.model].filter(Boolean).join(' / ') || 'Device',
      Status: device.statusName || 'Not Set',
      'Current Location': device.locationName || device.storeName || device.soiledRoomName || 'Not Set',
      'Location Type': device.locationType || '',
      Store: device.storeName || '',
      'Bed/Location': device.locationName || '',
      'Soiled Room': device.soiledRoomName || '',
      Model: device.model || '',
      'Serial Number': device.serialNumber || '',
      Notes: device.notes || '',
    }));
    cursor = page.cursor;
    guard += 1;
    if (!page.hasMore || !cursor || guard > 20) break;
  } while (true);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Current Report');
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  const uri = `${FileSystem.documentDirectory}Respiratory_Current_Report.xlsx`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
  return uri;
}

export async function loadRespiratoryLogs(assetTag: string, maxRows = 15) {
  const normalized = normalizeAssetTag(assetTag);
  if (!normalized) return [];
  const snap = await getDocs(query(
    collection(db, LOG_COLLECTION),
    where('assetTagNormalized', '==', normalized),
    orderBy('changedAt', 'desc'),
    limit(maxRows),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as RespiratoryLog[];
}

function actorInfo(user?: any) {
  return {
    changedByEmployeeId: String(user?.employeeId || user?.id || user?.email || ''),
    changedByName: String(user?.fullName || user?.employeeName || user?.email || 'DutySync user'),
  };
}

export async function updateRespiratoryDeviceStatus(assetTag: string, patch: Partial<RespiratoryDevice>, user?: any) {
  const documentId = cleanText(assetTag);
  if (!documentId) throw new Error('Device identifier is required.');

  const ref = doc(db, DEVICE_COLLECTION, documentId);
  const beforeSnap = await getDoc(ref);
  if (!beforeSnap.exists()) throw new Error('Device was not found.');
  const before = beforeSnap.data() as RespiratoryDevice;

  const beforeStatusKey = normalizeStatusKey(before.statusId || before.statusName);
  const nextStatusKey = normalizeStatusKey(patch.statusId || patch.statusName);
  const beforeWasAvailableOrNotSet = !beforeStatusKey || beforeStatusKey === 'available';
  const nextIsAvailable = nextStatusKey === 'available';
  const nextIsActiveCycleStatus = !!nextStatusKey && nextStatusKey !== 'available' && nextStatusKey !== 'retired';

  let cycleId = before.currentCycleId || null;
  let cycleEvent: 'started' | 'updated' | 'completed' | 'none' = 'none';
  const cyclePatch: Partial<RespiratoryDevice> = {};

  if (beforeWasAvailableOrNotSet && nextIsActiveCycleStatus) {
    cycleId = makeCycleId(documentId);
    cycleEvent = 'started';
    cyclePatch.currentCycleId = cycleId;
    cyclePatch.cycleStatus = 'open';
    cyclePatch.cycleStartedAt = serverTimestamp();
    cyclePatch.cycleClosedAt = null;
  } else if (cycleId && nextIsAvailable && beforeStatusKey !== 'available') {
    cycleEvent = 'completed';
    cyclePatch.currentCycleId = null;
    cyclePatch.lastClosedCycleId = cycleId;
    cyclePatch.cycleStatus = 'closed';
    cyclePatch.cycleClosedAt = serverTimestamp();
  } else if (cycleId && nextIsActiveCycleStatus) {
    cycleEvent = 'updated';
    cyclePatch.cycleStatus = 'open';
  }

  const next = {
    ...patch,
    ...cyclePatch,
    assetTag: before.assetTag || '',
    assetTagNormalized: normalizeAssetTag(before.assetTagNormalized || before.assetTag),
    searchKey: makeSearchKey({ ...before, ...patch }),
    searchTokens: makeDeviceSearchTokens({ ...before, ...patch }),
    updatedAt: serverTimestamp(),
    updatedByEmployeeId: String(user?.employeeId || user?.id || ''),
    updatedByName: String(user?.fullName || user?.employeeName || user?.email || ''),
  };

  const beforeSummary = summarizeDeviceState(before);
  const afterSummary = summarizeDeviceState({ ...before, ...patch, ...cyclePatch });
  const action = cycleEvent === 'started' ? 'cycle_started' : cycleEvent === 'completed' ? 'cycle_completed' : 'device_update';

  const batch = writeBatch(db);
  batch.set(ref, next, { merge: true });
  batch.set(doc(collection(db, LOG_COLLECTION)), {
    assetTag: documentId,
    assetTagNormalized: normalizeAssetTag(documentId),
    action,
    cycleId,
    cycleEvent,
    before: beforeSummary,
    after: afterSummary,
    previousStatus: beforeSummary.statusName,
    newStatus: afterSummary.statusName,
    previousLocation: beforeSummary.locationName || beforeSummary.storeName || beforeSummary.soiledRoomName || '',
    newLocation: afterSummary.locationName || afterSummary.storeName || afterSummary.soiledRoomName || '',
    note: cleanText(patch.notes),
    changedAt: serverTimestamp(),
    ...actorInfo(user),
  });
  await batch.commit();
}

export async function saveRespiratoryDeviceMaster(device: Partial<RespiratoryDevice>, user?: any) {
  const currentDocumentId = cleanText(device.documentId);
  const officialAssetTag = normalizeAssetTag(device.officialAssetTag ?? (device.assetTagSource === 'serial_fallback' ? '' : device.assetTag));
  const serialNumber = cleanText(device.serialNumber);
  const serialNumberNormalized = normalizeAssetTag(serialNumber);
  const requestedIdentity = officialAssetTag || serialNumberNormalized;
  if (!requestedIdentity) throw new Error('Asset Tag or Serial Number is required.');
  if (!cleanText(device.deviceTypeName)) throw new Error('Device Type is required.');

  const propertyNumber = normalizeAssetTag(device.propertyNumber);
  const matches = await findExistingRespiratoryDeviceRefs(officialAssetTag, propertyNumber, serialNumberNormalized, currentDocumentId);
  const currentMatch = currentDocumentId ? matches.find((match) => match.snap.id === currentDocumentId) : undefined;
  const conflicts = matches.filter((match) => match.snap.id !== currentDocumentId);
  if (conflicts.length) {
    throw new Error(`Identifier conflict: ${requestedIdentity} is already linked to ${conflicts.length} other device record${conflicts.length === 1 ? '' : 's'}. No changes were saved.`);
  }
  const ref = currentDocumentId
    ? doc(db, DEVICE_COLLECTION, currentDocumentId)
    : officialAssetTag
      ? doc(db, DEVICE_COLLECTION, officialAssetTag)
      : doc(collection(db, DEVICE_COLLECTION));
  const snap = currentMatch?.snap || await getDoc(ref);
  if (!currentDocumentId && snap.exists()) {
    throw new Error(`Identifier conflict: ${requestedIdentity} already belongs to another device. No changes were saved.`);
  }
  const exists = snap.exists();
  const existing = exists ? hydrateRespiratoryDeviceIdentity(snap.data() as RespiratoryDevice, snap.id) : null;
  const resolvedOfficialAssetTag = officialAssetTag || resolveRespiratoryOfficialAssetTag(existing);
  const effectiveAssetTag = resolvedOfficialAssetTag || serialNumberNormalized;
  const assetTagSource = resolvedOfficialAssetTag ? 'official_asset_tag' : 'serial_fallback';
  const deviceTypeName = cleanText(device.deviceTypeName);
  const deviceTypeId = device.deviceTypeId || makeLookupId(deviceTypeName);

  const payload: RespiratoryDevice = {
    ...(!exists ? {
      statusId: null,
      statusName: '',
      locationId: null,
      locationName: '',
      soiledRoomId: null,
      soiledRoomName: '',
      storeId: null,
      storeName: '',
      locationType: '',
      currentCycleId: null,
      cycleStatus: 'none',
      cycleStartedAt: null,
      cycleClosedAt: null,
      lastClosedCycleId: null,
    } : {}),
    assetTag: resolvedOfficialAssetTag,
    assetTagNormalized: resolvedOfficialAssetTag,
    officialAssetTag: resolvedOfficialAssetTag,
    effectiveAssetTag,
    assetTagSource,
    propertyNumber,
    propertyNumberNormalized: propertyNumber,
    scanKeys: makeScanKeys(resolvedOfficialAssetTag, propertyNumber, serialNumberNormalized),
    deviceTypeId,
    deviceTypeName,
    serialNumber,
    serialNumberNormalized,
    model: cleanText(device.model),
    manufacturer: cleanText(device.manufacturer),
    description: cleanText(device.description),
    active: device.active !== false,
    notes: cleanText(device.notes),
    searchKey: makeSearchKey({ ...existing, ...device, assetTag: resolvedOfficialAssetTag, assetTagNormalized: resolvedOfficialAssetTag, officialAssetTag: resolvedOfficialAssetTag, effectiveAssetTag, assetTagSource, serialNumber, serialNumberNormalized, deviceTypeName }),
    searchTokens: makeDeviceSearchTokens({ ...existing, ...device, assetTag: resolvedOfficialAssetTag, assetTagNormalized: resolvedOfficialAssetTag, officialAssetTag: resolvedOfficialAssetTag, effectiveAssetTag, assetTagSource, propertyNumber, propertyNumberNormalized: propertyNumber, serialNumber, serialNumberNormalized, deviceTypeName }),
  };

  const batch = writeBatch(db);
  batch.set(ref, {
    ...payload,
    ...(exists ? {} : { createdAt: serverTimestamp() }),
    updatedAt: serverTimestamp(),
    updatedByEmployeeId: String(user?.employeeId || ''),
    updatedByName: String(user?.fullName || user?.employeeName || ''),
  }, { merge: true });
  batch.set(doc(collection(db, LOG_COLLECTION)), {
    assetTag: ref.id,
    assetTagNormalized: normalizeAssetTag(ref.id),
    action: exists ? 'device_master_update' : 'device_create',
    changedAt: serverTimestamp(),
    ...actorInfo(user),
  });
  if (deviceTypeId && deviceTypeName) {
    const typeLookup = { id: deviceTypeId, label: deviceTypeName, active: true, sortOrder: 100 };
    batch.set(doc(db, LOOKUP_COLLECTIONS.deviceTypes, deviceTypeId), {
      ...typeLookup,
      searchKey: makeLookupSearchKey(typeLookup),
      searchTokens: makeLookupTokens(typeLookup),
      updatedAt: serverTimestamp(),
      updatedByEmployeeId: String(user?.employeeId || ''),
      updatedByName: String(user?.fullName || user?.employeeName || ''),
    }, { merge: true });
  }
  await batch.commit();
}

export async function deactivateRespiratoryDevice(assetTag: string, user?: any) {
  const documentId = cleanText(assetTag);
  if (!documentId) throw new Error('Device identifier is required.');
  const ref = doc(db, DEVICE_COLLECTION, documentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Device was not found.');

  const batch = writeBatch(db);
  batch.set(ref, {
    active: false,
    statusId: 'retired',
    statusName: 'Retired',
    locationType: 'none',
    updatedAt: serverTimestamp(),
    updatedByEmployeeId: String(user?.employeeId || ''),
    updatedByName: String(user?.fullName || user?.employeeName || '')
  }, { merge: true });
  batch.set(doc(collection(db, LOG_COLLECTION)), {
    assetTag: documentId,
    assetTagNormalized: normalizeAssetTag(documentId),
    action: 'device_retired',
    changedAt: serverTimestamp(),
    ...actorInfo(user),
  });
  await batch.commit();
}

export async function saveRespiratoryLookupItem(kind: RespiratoryLookupKind, item: Partial<RespiratoryLookupItem>, user?: any) {
  const label = cleanText(item.label);
  if (!label) throw new Error('Name is required.');
  const id = item.id || makeLookupId(label);
  const normalizedItem = { ...item, id, label, active: item.active !== false, sortOrder: Number(item.sortOrder || 100) };
  await setDoc(doc(db, LOOKUP_COLLECTIONS[kind], id), {
    ...normalizedItem,
    searchKey: makeLookupSearchKey(normalizedItem),
    searchTokens: makeLookupTokens(normalizedItem),
    updatedAt: serverTimestamp(),
    updatedByEmployeeId: String(user?.employeeId || ''),
    updatedByName: String(user?.fullName || user?.employeeName || ''),
  }, { merge: true });
}

export async function deactivateRespiratoryLookupItem(kind: RespiratoryLookupKind, id: string, user?: any) {
  await setDoc(doc(db, LOOKUP_COLLECTIONS[kind], id), {
    active: false,
    updatedAt: serverTimestamp(),
    updatedByEmployeeId: String(user?.employeeId || ''),
    updatedByName: String(user?.fullName || user?.employeeName || ''),
  }, { merge: true });
}

function summarizeDeviceState(device: Partial<RespiratoryDevice>) {
  return {
    statusId: device.statusId || null,
    statusName: device.statusName || '',
    locationId: device.locationId || null,
    locationName: device.locationName || '',
    soiledRoomId: device.soiledRoomId || null,
    soiledRoomName: device.soiledRoomName || '',
    storeId: device.storeId || null,
    storeName: device.storeName || '',
    locationType: device.locationType || '',
    cycleId: device.currentCycleId || null,
    cycleStatus: device.cycleStatus || '',
  };
}

function sheetToRows(workbook: XLSX.WorkBook, sheetName: string) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false }) as Record<string, any>[];
}

function getField(row: Record<string, any>, aliases: string[]) {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const normalizedAlias = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = keys.find((key) => key.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedAlias);
    if (found) return row[found];
  }
  return '';
}

const ASSET_ALIASES = ['Asset Tag', 'AssetTag', 'Barcode', 'Device ID', 'Equipment ID', 'ID', 'Device Number', 'Device Number CC', 'Device Number ER'];
const PROPERTY_ALIASES = ['KFMC Property Number', 'KFMC Properity Number', 'Property Number', 'Property No', 'Property #', 'Properity Number', 'KFMC Property', 'KFMC Asset Number'];
const TYPE_ALIASES = ['Device Type', 'Device Type CC', 'Device Type ER', 'Equipment Type', 'Type'];
const SERIAL_ALIASES = ['Serial Number', 'Serial', 'SN'];
const MODEL_ALIASES = ['Model', 'Model Number'];
const MANUFACTURER_ALIASES = ['Manufacturer', 'Brand'];
const DESCRIPTION_ALIASES = ['Description', 'Equipment Description'];
const CATEGORY_ALIASES = ['Device Category', 'Category'];
const EQUIPMENT_ACTIVE_ALIASES = ['Equipment Active', 'Active'];
const TYPE_SORT_ALIASES = ['Type Sort Order', 'Sort Order', 'Type Sort'];
const STATUS_ALIASES = ['Status', 'Current Status'];
const LOCATION_ALIASES = ['Location', 'Current Location', 'Area'];
const HOSPITAL_ALIASES = ['Hospital/Unit', 'Hospital', 'Unit', 'Hospital Unit'];
const FLOOR_ALIASES = ['Floor'];
const WARD_ALIASES = ['Ward', 'Unit CC'];
const BED_ALIASES = ['Bed', 'KFMC ID', 'Beds CC', 'Bed ER'];
const SOILED_ALIASES = ['Soiled Room', 'SoiledRoom', 'Dirty Room', 'Soild Room'];
const STORE_ALIASES = ['Store', 'Stores', 'RT Store', 'Store Room', 'Storage'];
const NOTES_ALIASES = ['Notes', 'Comments', 'Comment GC', 'Comments ER'];

export async function parseRespiratoryImportFile(file: any): Promise<RespiratoryImportPreview> {
  const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
  const workbook = XLSX.read(base64, { type: 'base64' });
  return parseRespiratoryWorkbook(workbook, file.name || 'Respiratory Equipment.xlsx');
}

export function parseRespiratoryWorkbook(workbook: XLSX.WorkBook, fileName = 'Respiratory Equipment.xlsx'): RespiratoryImportPreview {
  const sheetNames = workbook.SheetNames || [];
  const templateEquipmentSheet = findSheet(sheetNames, ['Equipment']);
  const deviceTypesOnlySheet = findExactSheet(sheetNames, ['Device Types']);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (deviceTypesOnlySheet && !templateEquipmentSheet) {
    const deviceTypes = parseDeviceTypeRows(sheetToRows(workbook, deviceTypesOnlySheet), errors);
    if (!deviceTypes.length && !errors.length) errors.push('No respiratory equipment Device Type rows were found.');
    return {
      fileName,
      mode: 'device_types',
      devices: [],
      deviceTypes,
      statuses: [],
      locations: [],
      soiledRooms: [],
      stores: [],
      errors,
      warnings,
    };
  }

  const firstSheet = sheetNames[0];
  const equipmentRows = sheetToRows(workbook, templateEquipmentSheet || firstSheet);
  const mode: 'template' | 'legacy' = templateEquipmentSheet ? 'template' : 'legacy';

  const devices: RespiratoryDevice[] = [];
  const seenDevices = new Map<string, number>();
  const seenIdentifiers = new Map<string, number>();
  const deviceTypes: RespiratoryLookupItem[] = [];
  const statuses = parseStatusRows(sheetToRows(workbook, findSheet(sheetNames, ['Status Options', 'Statuses', 'Status'])));
  const locations = parseLocationRows(sheetToRows(workbook, findSheet(sheetNames, ['Locations', 'Location'])));
  const soiledRooms = parseSoiledRoomRows(sheetToRows(workbook, findSheet(sheetNames, ['Soiled Rooms', 'Soiled Room'])));
  const stores = parseStoreRows(sheetToRows(workbook, findSheet(sheetNames, ['Stores', 'Store'])));

  equipmentRows.forEach((row, index) => {
    const officialAssetTag = normalizeAssetTag(getField(row, ASSET_ALIASES));
    const serialNumber = cleanText(getField(row, SERIAL_ALIASES));
    const serialNumberNormalized = normalizeAssetTag(serialNumber);
    const assetTag = officialAssetTag;
    const deviceTypeName = normalizeDeviceTypeName(getField(row, TYPE_ALIASES));
    if (!assetTag && !serialNumberNormalized && !deviceTypeName && !rowHasData(row)) return;
    if (!assetTag && !serialNumberNormalized) {
      errors.push(`Row ${index + 2}: Asset Tag or Serial Number is required.`);
      return;
    }
    if (!officialAssetTag && serialNumberNormalized) {
      warnings.push(`Row ${index + 2}: Asset Tag is empty. Serial Number ${serialNumberNormalized} will be used as the fallback identifier.`);
    }
    const identityKey = assetTag || serialNumberNormalized;
    if (!deviceTypeName) {
      errors.push(`Row ${index + 2}: Device Type is required for ${identityKey}.`);
      return;
    }
    const existingIndex = seenDevices.get(identityKey);
    if (existingIndex !== undefined) {
      errors.push(`Row ${index + 2}: Duplicate equipment identifier ${identityKey} appears in the uploaded file.`);
    }
    seenDevices.set(identityKey, existingIndex ?? devices.length);
    const typeId = makeLookupId(deviceTypeName);
    const category = cleanText(getField(row, CATEGORY_ALIASES));
    const typeSortOrder = numberOrDefault(getField(row, TYPE_SORT_ALIASES), 100 + deviceTypes.length);
    const notes = cleanText(getField(row, NOTES_ALIASES));
    const propertyNumber = normalizeAssetTag(getField(row, PROPERTY_ALIASES));
    [officialAssetTag, propertyNumber, serialNumberNormalized].filter(Boolean).forEach((identifier) => {
      const previousRow = seenIdentifiers.get(identifier);
      if (previousRow !== undefined && previousRow !== index + 2) {
        errors.push(`Row ${index + 2}: ${identifier} conflicts with another Asset Tag, Property Number, or Serial Number in row ${previousRow}.`);
      } else {
        seenIdentifiers.set(identifier, index + 2);
      }
    });
    const deviceToImport: RespiratoryDevice = {
      assetTag,
      assetTagNormalized: assetTag,
      officialAssetTag,
      effectiveAssetTag: officialAssetTag || serialNumberNormalized,
      assetTagSource: officialAssetTag ? 'official_asset_tag' : 'serial_fallback',
      propertyNumber,
      propertyNumberNormalized: propertyNumber,
      scanKeys: makeScanKeys(assetTag, propertyNumber, serialNumberNormalized, officialAssetTag, officialAssetTag || serialNumberNormalized),
      deviceTypeId: typeId,
      deviceTypeName,
      serialNumber,
      serialNumberNormalized,
      model: cleanText(getField(row, MODEL_ALIASES)),
      manufacturer: cleanText(getField(row, MANUFACTURER_ALIASES)),
      description: cleanText(getField(row, DESCRIPTION_ALIASES)),
      notes,
      active: parseBoolean(getField(row, EQUIPMENT_ACTIVE_ALIASES), true),
    };
    const targetIndex = seenDevices.get(identityKey);
    if (targetIndex !== undefined && targetIndex < devices.length && (devices[targetIndex]?.assetTag || devices[targetIndex]?.serialNumberNormalized) === identityKey) devices[targetIndex] = deviceToImport;
    else devices.push(deviceToImport);
    addUniqueLookup(deviceTypes, deviceTypeName, { sortOrder: typeSortOrder, category, notes });

    if (mode === 'legacy') {
      const legacyStatus = normalizeLegacyStatus(getField(row, STATUS_ALIASES));
      const legacyLocation = buildLocationLabel(row);
      const legacySoiled = cleanText(getField(row, SOILED_ALIASES));
      if (legacyStatus) addUniqueLookup(statuses, legacyStatus, statusDefaults(legacyStatus));
      if (legacyLocation) addUniqueLookup(locations, legacyLocation, locationFields(row));
      if (legacySoiled) addUniqueLookup(soiledRooms, legacySoiled, soiledRoomFields(row));
    }
  });

  if (!devices.length && !errors.length) {
    errors.push('No respiratory equipment rows were found.');
  }

  return {
    fileName,
    mode,
    devices,
    deviceTypes,
    statuses: statuses.length ? statuses : DEFAULT_RESPIRATORY_STATUSES,
    locations,
    soiledRooms,
    stores,
    errors,
    warnings,
  };
}

function findSheet(sheetNames: string[], candidates: string[]) {
  return sheetNames.find((name) => candidates.some((candidate) => name.toLowerCase().includes(candidate.toLowerCase()))) || '';
}

function findExactSheet(sheetNames: string[], candidates: string[]) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const candidateKeys = new Set(candidates.map(normalize));
  return sheetNames.find((name) => candidateKeys.has(normalize(name))) || '';
}

function parseDeviceTypeRows(rows: Record<string, any>[], errors: string[]) {
  const result: RespiratoryLookupItem[] = [];
  const seenIds = new Set<string>();
  const seenSortOrders = new Map<number, number>();

  rows.forEach((row, index) => {
    const excelRow = index + 2;
    const label = normalizeDeviceTypeName(getField(row, ['Device Type', 'Equipment Type', 'Type', 'Name', 'Label']));
    if (!label && !rowHasData(row)) return;
    if (!label) {
      errors.push(`Row ${excelRow}: Device Type is required.`);
      return;
    }

    const id = makeLookupId(label);
    if (seenIds.has(id)) {
      errors.push(`Row ${excelRow}: Duplicate Device Type ${label}.`);
      return;
    }
    seenIds.add(id);

    const sortOrder = numberOrDefault(getField(row, TYPE_SORT_ALIASES), index + 1);
    const previousSortRow = seenSortOrders.get(sortOrder);
    if (previousSortRow !== undefined) {
      errors.push(`Row ${excelRow}: Type Sort Order ${sortOrder} is already used in row ${previousSortRow}.`);
      return;
    }
    seenSortOrders.set(sortOrder, excelRow);

    result.push({
      id,
      label,
      category: cleanText(getField(row, CATEGORY_ALIASES)),
      active: parseBoolean(getField(row, ['Active', 'Equipment Active']), true),
      sortOrder,
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });

  return result;
}

function parseLookupRows(rows: Record<string, any>[], aliases: string[]) {
  const result: RespiratoryLookupItem[] = [];
  rows.forEach((row, index) => {
    const label = cleanText(getField(row, ['Name', 'Label', ...aliases]));
    if (!label) return;
    const id = makeLookupId(label);
    if (result.find((item) => item.id === id)) return;
    result.push({
      id,
      label,
      active: parseBoolean(getField(row, ['Active']), true),
      sortOrder: numberOrDefault(getField(row, ['Sort Order', 'Sort']), index + 1),
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });
  return result;
}

function parseStatusRows(rows: Record<string, any>[]) {
  const result: RespiratoryLookupItem[] = [];
  rows.forEach((row, index) => {
    const label = normalizeLegacyStatus(getField(row, ['Status', 'Name', 'Label']));
    if (!label) return;
    addUniqueLookup(result, label, {
      active: parseBoolean(getField(row, ['Active']), true),
      sortOrder: numberOrDefault(getField(row, ['Sort Order', 'Sort']), index + 1),
      requiresLocation: parseBoolean(getField(row, ['Requires Location', 'Need Location']), false),
      requiresSoiledRoom: parseBoolean(getField(row, ['Requires Soiled Room', 'Need Soiled Room']), false),
      targetType: cleanText(getField(row, ['Target Type', 'Location Type'])) as any || statusDefaults(label).targetType,
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });
  return result;
}

function parseLocationRows(rows: Record<string, any>[]) {
  const result: RespiratoryLookupItem[] = [];
  rows.forEach((row, index) => {
    const label = cleanText(getField(row, ['Name', 'Label', ...LOCATION_ALIASES])) || buildLocationLabel(row);
    if (!label) return;
    addUniqueLookup(result, label, {
      ...locationFields(row),
      active: parseBoolean(getField(row, ['Active']), true),
      sortOrder: numberOrDefault(getField(row, ['Sort Order', 'Sort']), index + 1),
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });
  return result;
}

function parseSoiledRoomRows(rows: Record<string, any>[]) {
  const result: RespiratoryLookupItem[] = [];
  rows.forEach((row, index) => {
    const label = cleanText(getField(row, ['Name', 'Label', ...SOILED_ALIASES]));
    if (!label) return;
    addUniqueLookup(result, label, {
      ...soiledRoomFields(row),
      active: parseBoolean(getField(row, ['Active']), true),
      sortOrder: numberOrDefault(getField(row, ['Sort Order', 'Sort']), index + 1),
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });
  return result;
}

function parseStoreRows(rows: Record<string, any>[]) {
  const result: RespiratoryLookupItem[] = [];
  rows.forEach((row, index) => {
    const label = cleanText(getField(row, ['Name', 'Label', ...STORE_ALIASES]));
    if (!label) return;
    addUniqueLookup(result, label, {
      hospitalUnit: cleanText(getField(row, HOSPITAL_ALIASES)),
      floor: cleanText(getField(row, FLOOR_ALIASES)),
      active: parseBoolean(getField(row, ['Active']), true),
      sortOrder: numberOrDefault(getField(row, ['Sort Order', 'Sort']), index + 1),
      notes: cleanText(getField(row, NOTES_ALIASES)),
    });
  });
  return result;
}

function addUniqueLookup(rows: RespiratoryLookupItem[], label: string, extra: Partial<RespiratoryLookupItem> = {}) {
  const id = makeLookupId(label);
  if (!id || rows.find((row) => row.id === id)) return;
  rows.push({ id, label, active: extra.active !== false, sortOrder: extra.sortOrder || 100 + rows.length, ...extra });
}

function rowHasData(row: Record<string, any>) {
  return Object.values(row).some((value) => cleanText(value));
}

function parseBoolean(value: any, defaultValue: boolean) {
  const raw = cleanText(value).toLowerCase();
  if (!raw) return defaultValue;
  if (['yes', 'y', 'true', '1', 'active'].includes(raw)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(raw)) return false;
  return defaultValue;
}

function numberOrDefault(value: any, defaultValue: number) {
  const parsed = Number(String(value || '').replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function normalizeDeviceTypeName(value: any) {
  const text = cleanText(value);
  if (text.toUpperCase() === 'VAPOTHERM') return 'Vapotherm';
  return text;
}

function normalizeLegacyStatus(value: any) {
  const text = cleanText(value);
  const key = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (key === 'ready') return 'Available';
  if (key === 'started on patient') return 'In Use';
  if (key === 'soild' || key === 'soiled') return 'In Soiled Room';
  if (key === 'malfunctioning') return 'Maintenance';
  return text;
}

function statusDefaults(label: string): Partial<RespiratoryLookupItem> {
  const found = DEFAULT_RESPIRATORY_STATUSES.find((status) => status.label.toLowerCase() === label.toLowerCase());
  return found || {};
}

function locationFields(row: Record<string, any>): Partial<RespiratoryLookupItem> {
  return {
    hospitalUnit: cleanText(getField(row, HOSPITAL_ALIASES)),
    floor: cleanText(getField(row, FLOOR_ALIASES)),
    ward: cleanText(getField(row, WARD_ALIASES)),
    bed: cleanText(getField(row, BED_ALIASES)),
  };
}

function soiledRoomFields(row: Record<string, any>): Partial<RespiratoryLookupItem> {
  return {
    hospitalUnit: cleanText(getField(row, HOSPITAL_ALIASES)),
    floor: cleanText(getField(row, FLOOR_ALIASES)),
  };
}

function buildLocationLabel(row: Record<string, any>) {
  const direct = cleanText(getField(row, LOCATION_ALIASES));
  if (direct) return direct;
  return [
    getField(row, HOSPITAL_ALIASES),
    getField(row, FLOOR_ALIASES),
    getField(row, WARD_ALIASES),
    getField(row, BED_ALIASES),
  ].map(cleanText).filter(Boolean).join(' / ');
}


type RespiratoryDeviceRefMatch = {
  ref: ReturnType<typeof doc>;
  snap: DocumentSnapshot<DocumentData>;
};

async function findExistingRespiratoryDeviceRefs(assetTag: string, propertyNumber?: string, serialNumber?: string, currentDocumentId?: string) {
  const normalizedAsset = normalizeAssetTag(assetTag);
  const normalizedProperty = normalizeAssetTag(propertyNumber);
  const normalizedSerial = normalizeAssetTag(serialNumber);
  const matches = new Map<string, RespiratoryDeviceRefMatch>();

  for (const documentId of Array.from(new Set([currentDocumentId, normalizedAsset, normalizedProperty, normalizedSerial].filter((value) => Boolean(value) && !String(value).includes('/'))))) {
    const directRef = doc(db, DEVICE_COLLECTION, documentId);
    const directSnap = await getDoc(directRef);
    if (directSnap.exists()) matches.set(directSnap.id, { ref: directRef, snap: directSnap });
  }

  const candidateKeys = Array.from(new Set([
    normalizeAssetTag(propertyNumber),
    normalizeAssetTag(serialNumber),
    normalizedAsset,
  ].filter(Boolean)));
  if (candidateKeys.length) {
    const candidateSnap = await getDocs(query(
      collection(db, DEVICE_COLLECTION),
      where('scanKeys', 'array-contains-any', candidateKeys.slice(0, 10)),
      limit(10),
    ));
    candidateSnap.docs.forEach((snapshot) => matches.set(snapshot.id, { ref: doc(db, DEVICE_COLLECTION, snapshot.id), snap: snapshot }));
  }

  for (const legacyIdentifier of [normalizedProperty, normalizedSerial].filter(Boolean)) {
    const hasExactIdentifier = Array.from(matches.values()).some(({ snap }) => {
      const data = snap.data() as RespiratoryDevice;
      return [
        resolveRespiratoryOfficialAssetTag(data),
        normalizeAssetTag(data.propertyNumberNormalized || data.propertyNumber),
        normalizeAssetTag(data.serialNumberNormalized || data.serialNumber),
      ].includes(legacyIdentifier);
    });
    if (!hasExactIdentifier) {
      const legacySnap = await getDocs(query(
      collection(db, DEVICE_COLLECTION),
      where('searchTokens', 'array-contains', normalizeSearchText(legacyIdentifier)),
      limit(10),
      ));
      legacySnap.docs.forEach((snapshot) => {
        const data = snapshot.data() as RespiratoryDevice;
        if ([
          resolveRespiratoryOfficialAssetTag(data),
          normalizeAssetTag(data.propertyNumberNormalized || data.propertyNumber),
          normalizeAssetTag(data.serialNumberNormalized || data.serialNumber),
        ].includes(legacyIdentifier)) {
          matches.set(snapshot.id, { ref: doc(db, DEVICE_COLLECTION, snapshot.id), snap: snapshot });
        }
      });
    }
  }
  return Array.from(matches.values());
}

export async function commitRespiratoryImport(preview: RespiratoryImportPreview, user?: any) {
  if (preview.errors.length) throw new Error('Import preview has errors. Fix the file before confirming.');

  let batch = writeBatch(db);
  let pending = 0;
  let created = 0;
  let updated = 0;
  let lookups = 0;

  async function commitIfNeeded(force = false) {
    if (pending > 0 && (force || pending >= 420)) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  for (const [kind, items] of Object.entries({
    deviceTypes: preview.deviceTypes,
    statuses: preview.statuses,
    locations: preview.locations,
    soiledRooms: preview.soiledRooms,
    stores: preview.stores,
  }) as Array<[RespiratoryLookupKind, RespiratoryLookupItem[]]>) {
    for (const item of items) {
      if (!item.id || !item.label) continue;
      const normalizedLookup = { ...item, active: item.active !== false };
      batch.set(doc(db, LOOKUP_COLLECTIONS[kind], item.id), {
        ...normalizedLookup,
        searchKey: makeLookupSearchKey(normalizedLookup),
        searchTokens: makeLookupTokens(normalizedLookup),
        updatedAt: serverTimestamp(),
        updatedByEmployeeId: String(user?.employeeId || ''),
        updatedByName: String(user?.fullName || user?.employeeName || ''),
      }, { merge: true });
      pending++;
      lookups++;
      await commitIfNeeded();
    }
  }

  for (const deviceRow of preview.devices) {
    const assetTag = normalizeAssetTag(deviceRow.assetTag);
    const officialAssetTag = normalizeAssetTag(deviceRow.officialAssetTag);
    const propertyNumber = normalizeAssetTag(deviceRow.propertyNumber);
    const serialNumber = cleanText(deviceRow.serialNumber);
    const serialNumberNormalized = normalizeAssetTag(deviceRow.serialNumberNormalized || serialNumber);
    const matches = await findExistingRespiratoryDeviceRefs(assetTag, propertyNumber, serialNumberNormalized);
    if (matches.length > 1) {
      throw new Error(`Import stopped: ${assetTag || serialNumberNormalized} matches multiple equipment records. No ambiguous device was updated.`);
    }
    const match = matches[0];
    const ref = match?.ref || (officialAssetTag ? doc(db, DEVICE_COLLECTION, officialAssetTag) : doc(collection(db, DEVICE_COLLECTION)));
    const existingSnap = match?.snap || await getDoc(ref);
    const exists = existingSnap.exists();
    const existing = exists ? hydrateRespiratoryDeviceIdentity(existingSnap.data() as RespiratoryDevice, existingSnap.id) : null;
    const finalAssetTag = officialAssetTag || resolveRespiratoryOfficialAssetTag(existing);
    const resolvedOfficialAssetTag = officialAssetTag || resolveRespiratoryOfficialAssetTag(existing);
    const effectiveAssetTag = resolvedOfficialAssetTag || serialNumberNormalized;
    const assetTagSource = resolvedOfficialAssetTag ? 'official_asset_tag' : 'serial_fallback';
    if (match && normalizeAssetTag(match.snap.id) !== assetTag) {
      preview.warnings.push(`Equipment identifier ${assetTag || serialNumberNormalized} matched one existing device by Property Number or Serial Number. That device was updated.`);
    }
    const devicePayload: RespiratoryDevice = {
      ...(!exists ? {
        statusId: null,
        statusName: '',
        locationId: null,
        locationName: '',
        soiledRoomId: null,
        soiledRoomName: '',
        storeId: null,
        storeName: '',
        locationType: '',
      currentCycleId: null,
      cycleStatus: 'none',
      cycleStartedAt: null,
      cycleClosedAt: null,
      lastClosedCycleId: null,
      } : {}),
      assetTag: finalAssetTag,
      assetTagNormalized: finalAssetTag,
      officialAssetTag: resolvedOfficialAssetTag,
      effectiveAssetTag,
      assetTagSource,
      propertyNumber,
      propertyNumberNormalized: propertyNumber,
      scanKeys: makeScanKeys(resolvedOfficialAssetTag, propertyNumber, serialNumberNormalized),
      deviceTypeId: deviceRow.deviceTypeId,
      deviceTypeName: deviceRow.deviceTypeName,
      serialNumber,
      serialNumberNormalized,
      model: deviceRow.model || '',
      manufacturer: deviceRow.manufacturer || '',
      description: deviceRow.description || '',
      notes: deviceRow.notes || '',
      active: deviceRow.active !== false,
      searchKey: makeSearchKey({
        ...existing,
        ...deviceRow,
        assetTag: finalAssetTag,
        assetTagNormalized: finalAssetTag,
        officialAssetTag: resolvedOfficialAssetTag,
        effectiveAssetTag,
        assetTagSource,
        propertyNumber,
        propertyNumberNormalized: propertyNumber,
        serialNumber,
        serialNumberNormalized,
      }),
      searchTokens: makeDeviceSearchTokens({
        ...existing,
        ...deviceRow,
        assetTag: finalAssetTag,
        assetTagNormalized: finalAssetTag,
        officialAssetTag: resolvedOfficialAssetTag,
        effectiveAssetTag,
        assetTagSource,
        propertyNumber,
        propertyNumberNormalized: propertyNumber,
        serialNumber,
        serialNumberNormalized,
      }),
    };
    batch.set(ref, {
      ...devicePayload,
      ...(exists ? {} : { createdAt: serverTimestamp() }),
      updatedAt: serverTimestamp(),
      updatedByEmployeeId: String(user?.employeeId || ''),
      updatedByName: String(user?.fullName || user?.employeeName || ''),
    }, { merge: true });
    batch.set(doc(collection(db, LOG_COLLECTION)), {
      assetTag: ref.id,
      assetTagNormalized: normalizeAssetTag(ref.id),
      action: exists ? 'device_master_update' : 'device_create',
      changedAt: serverTimestamp(),
      ...actorInfo(user),
    });
    pending += 2;
    if (exists) updated++;
    else created++;
    await commitIfNeeded();
  }

  await commitIfNeeded(true);
  return { created, updated, lookups, devices: preview.devices.length };
}

export async function exportRespiratoryTemplate() {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([
    {
      'Asset Tag': 'VENT-001',
      'KFMC Property Number': 'KFMC-0001',
      'Device Type': 'Ventilator',
      'Device Category': 'Ventilation',
      Model: '',
      'Serial Number': '',
      Description: '',
      'Equipment Active': 'Yes',
      'Type Sort Order': 1,
      Notes: '',
    },
  ]), 'Equipment');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(DEFAULT_RESPIRATORY_STATUSES.map((status) => ({
    Status: status.label,
    Active: status.active !== false ? 'Yes' : 'No',
    'Sort Order': status.sortOrder || 100,
    'Requires Location': status.requiresLocation ? 'Yes' : 'No',
    'Requires Soiled Room': status.requiresSoiledRoom ? 'Yes' : 'No',
    'Target Type': status.targetType || 'none',
    Notes: '',
  }))), 'Status Options');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{
    'Hospital/Unit': 'KFMC',
    Floor: '',
    Ward: 'ICU',
    Bed: '',
    Active: 'Yes',
    'Sort Order': 1,
    Notes: '',
  }]), 'Locations');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{
    'Soiled Room': 'Soiled Room 1',
    'Hospital/Unit': 'KFMC',
    Floor: '',
    Active: 'Yes',
    'Sort Order': 1,
    Notes: '',
  }]), 'Soiled Rooms');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{
    Store: 'RT Store Room',
    'Hospital/Unit': 'KFMC',
    Floor: '',
    Active: 'Yes',
    'Sort Order': 1,
    Notes: '',
  }]), 'Stores');

  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  const uri = `${FileSystem.documentDirectory}Respiratory_Equipment_Template.xlsx`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
  return uri;
}
