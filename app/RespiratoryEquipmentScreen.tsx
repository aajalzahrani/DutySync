import Ionicons from './icons/DutySyncIonicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyBox, FieldRow, PremiumCard, formatDateTime, ui } from './DutySyncUI';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import EquipmentPlateScannerModal from './components/EquipmentPlateScannerModal';
import AdaptiveGrid from './components/AdaptiveGrid';
import { EquipmentHero, EquipmentMenuCard } from './components/OperationalPremiumVisuals';
import {
  findDemoEquipment,
  getDemoEquipmentLogs,
  getDemoEquipmentLookups,
  getDemoEquipmentReadiness,
  getDemoReadinessDevices,
  searchDemoEquipment,
} from './demo/demoEquipmentRepository';
import { useDemoMode } from './demo/DemoModeContext';
import { isDemoUser } from './demoData';
import { findEquipmentByUniversalIdentifier, normalizeEquipmentIdentifier } from './equipmentIdentifierUtils';
import {
  RespiratoryDevice,
  RespiratoryLookupItem,
  RespiratoryReadinessRow,
  canUpdateRespiratoryEquipment,
  canViewRespiratoryEquipment,
  getRespiratoryDocumentId,
  lookupRespiratoryDevices,
  resolveRespiratoryEffectiveAssetTag,
  resolveRespiratoryOfficialAssetTag,
  loadMoreRespiratoryDevices,
  loadRespiratoryLogs,
  loadRespiratoryLookups,
  exportRespiratoryReportExcel,
  loadRespiratoryReadiness,
  loadRespiratoryReadinessDevices,
  loadRespiratoryReportPage,
  searchRespiratoryDevices,
  updateRespiratoryDeviceStatus,
} from './respiratoryEquipmentService';

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;
type Mode = 'menu' | 'update' | 'search' | 'report' | 'readiness';
type TargetType = 'store' | 'location' | 'soiledRoom' | 'none';
type ScannerTarget = 'update' | 'search';
type ReadinessGroup = 'available' | 'in-use' | 'soiled-cleaning' | 'maintenance' | 'missing';

type Lookups = {
  deviceTypes: RespiratoryLookupItem[];
  statuses: RespiratoryLookupItem[];
  locations: RespiratoryLookupItem[];
  soiledRooms: RespiratoryLookupItem[];
  stores: RespiratoryLookupItem[];
};

const emptyLookups: Lookups = { deviceTypes: [], statuses: [], locations: [], soiledRooms: [], stores: [] };

const STATUS_COLORS: Record<string, { bg: string; fg: string; border: string }> = {
  available: { bg: '#E7F7EE', fg: '#137A3A', border: '#A9E3BF' },
  'in-use': { bg: '#EAF2FF', fg: '#1E5AA8', border: '#B9D4FF' },
  'in-cleaning': { bg: '#FFF3E2', fg: '#A45A00', border: '#FFD79E' },
  'in-soiled-room': { bg: '#F4E8DF', fg: '#7A3E1D', border: '#DFC1AC' },
  maintenance: { bg: '#FFECEC', fg: '#B42318', border: '#FFC5C0' },
  missing: { bg: '#F1F3F5', fg: '#5B6573', border: '#D8DDE3' },
  retired: { bg: '#ECEEF2', fg: '#2F3542', border: '#C8CED8' },
};

function statusTarget(status?: RespiratoryLookupItem | null): TargetType {
  const id = String(status?.id || '').toLowerCase();
  const label = String(status?.label || '').toLowerCase();
  if (status?.targetType) return status.targetType as TargetType;
  if (id === 'available' || label === 'available' || id === 'maintenance' || label === 'maintenance') return 'store';
  if (id === 'in-use' || label === 'in use') return 'location';
  if (id === 'in-cleaning' || label === 'in cleaning' || id === 'in-soiled-room' || label === 'in soiled room') return 'soiledRoom';
  return 'none';
}

function currentLocationLabel(device: RespiratoryDevice | null) {
  if (!device) return 'Not Set';
  if (device.locationType === 'store') return device.storeName || 'Not Set';
  if (device.locationType === 'soiledRoom') return device.soiledRoomName || 'Not Set';
  if (device.locationType === 'location') return device.locationName || 'Not Set';
  return device.locationName || device.storeName || device.soiledRoomName || 'Not Set';
}

function rowSearchText(row: RespiratoryLookupItem) {
  return [row.label, row.hospitalUnit, row.floor, row.ward, row.bed, row.notes]
    .filter(Boolean)
    .join(' ')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function SearchableLookup({ title, placeholder, rows, selectedId, onSelect, onClear, emptyText }: {
  title: string;
  placeholder: string;
  rows: RespiratoryLookupItem[];
  selectedId: string;
  onSelect: (row: RespiratoryLookupItem) => void;
  onClear?: () => void;
  emptyText?: string;
}) {
  const [text, setText] = useState('');
  const selected = rows.find((row) => row.id === selectedId);
  const localFiltered = useMemo(() => {
    const key = text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!key) return [];
    return rows.filter((row) => rowSearchText(row).includes(key));
  }, [rows, text]);
  const visibleRows = localFiltered.slice(0, 10);

  function choose(row: RespiratoryLookupItem) {
    onSelect(row);
    setText(row.label);
    Keyboard.dismiss();
  }

  function clearSelection() {
    setText('');
    onClear?.();
  }

  return (
    <View style={s.lookupSearchBlock}>
      <Text style={s.choiceTitle}>{title}</Text>
      {!!selected && (
        <View style={s.selectedLookupRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.selectedLookupLabel}>Selected</Text>
            <Text style={s.selectedText}>{selected.label}</Text>
          </View>
          <TouchableOpacity style={s.clearLookupBtn} onPress={clearSelection} activeOpacity={0.88}>
            <Ionicons name="close" size={18} color={colors.navy} />
          </TouchableOpacity>
        </View>
      )}
      <View style={s.lookupInputRow}>
        <Ionicons name="search-outline" size={20} color={colors.mutedText} />
        <TextInput value={text} onChangeText={setText} placeholder={placeholder} placeholderTextColor={colors.mutedText} style={s.lookupInput} returnKeyType="done" autoCorrect={false} />
        {!!text && (
          <TouchableOpacity onPress={clearSelection} activeOpacity={0.8} hitSlop={TAP_HIT_SLOP}>
            <Ionicons name="close-circle" size={22} color={colors.mutedText} />
          </TouchableOpacity>
        )}
      </View>
      {!text.trim() ? <Text style={s.helperText}>Start typing to filter the loaded list instantly.</Text> : null}
      {!!text.trim() ? <Text style={s.helperText}>{localFiltered.length} result{localFiltered.length === 1 ? '' : 's'}</Text> : null}
      {!!text.trim() && !localFiltered.length ? <Text style={s.helperText}>{emptyText || 'No matching options found.'}</Text> : null}
      {visibleRows.map((row) => (
        <TouchableOpacity key={row.id} style={[s.lookupResult, selectedId === row.id && s.lookupResultOn]} onPress={() => choose(row)} activeOpacity={0.88}>
          <View style={{ flex: 1 }}>
            <Text style={s.lookupResultTitle}>{row.label}</Text>
            {!![row.hospitalUnit, row.floor, row.ward, row.bed].filter(Boolean).length && (
              <Text style={s.lookupResultMeta}>{[row.hospitalUnit, row.floor, row.ward, row.bed].filter(Boolean).join(' / ')}</Text>
            )}
          </View>
          {selectedId === row.id ? <Ionicons name="checkmark-circle" size={22} color={colors.navy} /> : null}
        </TouchableOpacity>
      ))}
    </View>
  );
}

function canExportRespiratoryReport(role?: string) {
  const value = String(role || '').toLowerCase();
  return value.includes('owner') || value.includes('operation') || value.includes('line') || value.includes('supervisor');
}

function logActionLabel(action?: string) {
  const key = String(action || '').toLowerCase();
  if (key === 'device_create') return 'Device created';
  if (key === 'device_master_update') return 'Device details updated';
  if (key === 'device_update') return 'Status/location updated';
  if (key === 'device_deactivate') return 'Device deactivated';
  if (key === 'device_retired') return 'Device retired';
  if (key === 'cycle_started') return 'Cycle started';
  if (key === 'cycle_completed') return 'Cycle completed';
  return cleanActionText(action || 'Update');
}

function cleanActionText(action: string) {
  return action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}


function logDetailText(log: any): string {
  const before = log.before || {};
  const after = log.after || {};
  const parts: string[] = [];
  const previousStatus = log.previousStatus || before.statusName || '';
  const newStatus = log.newStatus || after.statusName || '';
  if (previousStatus || newStatus) parts.push(`${previousStatus || 'Not Set'} → ${newStatus || 'Not Set'}`);
  const previousLocation = log.previousLocation || before.locationName || before.storeName || before.soiledRoomName || '';
  const newLocation = log.newLocation || after.locationName || after.storeName || after.soiledRoomName || '';
  if (previousLocation || newLocation) parts.push(`${previousLocation || 'No active location'} → ${newLocation || 'No active location'}`);
  if (log.cycleEvent === 'started') parts.push('New usage cycle opened');
  if (log.cycleEvent === 'completed') parts.push('Usage cycle closed');
  return parts.join(' • ');
}

export default function RespiratoryEquipmentScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const demoMode = useDemoMode();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<Mode>('menu');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<ScannerTarget>('update');
  const [manualAssetTag, setManualAssetTag] = useState('');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);
  const [lookups, setLookups] = useState<Lookups>(emptyLookups);
  const [device, setDevice] = useState<RespiratoryDevice | null>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [results, setResults] = useState<RespiratoryDevice[]>([]);
  const [resultCursor, setResultCursor] = useState<any>(null);
  const [hasMoreResults, setHasMoreResults] = useState(false);
  const [searched, setSearched] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reportRows, setReportRows] = useState<RespiratoryDevice[]>([]);
  const [reportCursor, setReportCursor] = useState<any>(null);
  const [hasMoreReport, setHasMoreReport] = useState(false);
  const [loadingMoreReport, setLoadingMoreReport] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [readinessRows, setReadinessRows] = useState<RespiratoryReadinessRow[]>([]);
  const [loadingReadiness, setLoadingReadiness] = useState(false);
  const [readinessDetail, setReadinessDetail] = useState<{ row: RespiratoryReadinessRow; group: ReadinessGroup; label: string } | null>(null);
  const [readinessDevices, setReadinessDevices] = useState<RespiratoryDevice[]>([]);
  const [readinessCursor, setReadinessCursor] = useState<any>(null);
  const [hasMoreReadinessDevices, setHasMoreReadinessDevices] = useState(false);
  const [loadingReadinessDevices, setLoadingReadinessDevices] = useState(false);
  const [statusId, setStatusId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [soiledRoomId, setSoiledRoomId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState('');
  const scanLockedRef = useRef(false);
  const skipNextUpdateAutoRef = useRef(false);
  const skipNextSearchAutoRef = useRef(false);
  const deviceRequestRef = useRef(0);
  const searchRequestRef = useRef(0);
  const localDeviceCacheRef = useRef<Map<string, RespiratoryDevice>>(new Map());
  const inFlightDeviceLookupRef = useRef<Map<string, Promise<any>>>(new Map());
  const lastDeviceLookupRef = useRef('');
  const lastSearchRef = useRef('');

  const canView = canViewRespiratoryEquipment(user?.role);
  const canUpdate = canUpdateRespiratoryEquipment(user?.role);
  const canExport = canExportRespiratoryReport(user?.role);
  const updateStatuses = useMemo(() => lookups.statuses.filter((row) => row.id !== 'retired' && String(row.label || '').toLowerCase() !== 'retired'), [lookups.statuses]);
  const selectedStatus = useMemo(() => updateStatuses.find((row) => row.id === statusId), [updateStatuses, statusId]);
  const selectedLocation = useMemo(() => lookups.locations.find((row) => row.id === locationId), [lookups.locations, locationId]);
  const selectedStore = useMemo(() => lookups.stores.find((row) => row.id === storeId), [lookups.stores, storeId]);
  const selectedSoiledRoom = useMemo(() => lookups.soiledRooms.find((row) => row.id === soiledRoomId), [lookups.soiledRooms, soiledRoomId]);
  const targetType = statusTarget(selectedStatus);

  useEffect(() => {
    if (!canView) return;
    if (demo) {
      setLookups(getDemoEquipmentLookups());
      return;
    }
    loadRespiratoryLookups()
      .then((rows: any) => setLookups({ ...emptyLookups, ...rows, stores: rows.stores || [] }))
      .catch((error) => {
        console.log('Respiratory lookup load error:', error);
        setLookups(emptyLookups);
      });
  }, [canView, demo]);

  useEffect(() => {
    navigation?.setOptions?.({ gestureEnabled: Platform.OS === 'ios' && mode === 'menu' });
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode !== 'menu') {
        setMode('menu');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [mode, navigation]);

  function hydrateForm(nextDevice: RespiratoryDevice | null) {
    setDevice(nextDevice);
    setStatusId(String(nextDevice?.statusId || ''));
    setLocationId('');
    setStoreId('');
    setSoiledRoomId('');
    setNotes('');
  }

  function cacheDevice(nextDevice: RespiratoryDevice) {
    const key = getRespiratoryDocumentId(nextDevice) || resolveRespiratoryEffectiveAssetTag(nextDevice);
    if (key) localDeviceCacheRef.current.set(key, nextDevice);
  }

  async function loadDevice(identifier: string, options: { silentNotFound?: boolean; force?: boolean } = {}) {
    const tag = identifier.trim();
    if (!tag) {
      if (!options.silentNotFound) Alert.alert('Device identifier required', 'Scan or enter an Asset Tag, KFMC Property Number, or Serial Number.');
      return;
    }
    const normalized = normalizeEquipmentIdentifier(tag);
    if (!options.force && options.silentNotFound && normalized === lastDeviceLookupRef.current) return;
    lastDeviceLookupRef.current = normalized;
    const requestId = ++deviceRequestRef.current;
    try {
      setLoading(true);
      setLookupFeedback('Searching...');
      const localMatches = findEquipmentByUniversalIdentifier(Array.from(localDeviceCacheRef.current.values()), normalized);
      let result;
      if (localMatches.length) {
        result = { matches: localMatches };
      } else if (demo) {
        result = { matches: findDemoEquipment(demoMode.state, normalized) };
      } else {
        let request = inFlightDeviceLookupRef.current.get(normalized);
        if (!request) {
          request = lookupRespiratoryDevices(normalized, Array.from(localDeviceCacheRef.current.values()));
          inFlightDeviceLookupRef.current.set(normalized, request);
          const cleanup = () => {
            if (inFlightDeviceLookupRef.current.get(normalized) === request) inFlightDeviceLookupRef.current.delete(normalized);
          };
          void request.then(cleanup, cleanup);
        }
        result = await request;
      }
      if (requestId !== deviceRequestRef.current) return;
      if (result.matches.length > 1) {
        hydrateForm(null);
        setLogs([]);
        setLookupFeedback('Multiple devices match this identifier.');
        Alert.alert('Multiple matches', 'More than one active device uses this identifier. Open Device Master to resolve the conflict before approval.');
        return;
      }
      const nextDevice = result.matches[0]?.device || null;
      if (!nextDevice) {
        if (!options.silentNotFound) {
          hydrateForm(null);
          setLogs([]);
          Alert.alert('Not found', 'No active respiratory equipment device was found for this Asset Tag, KFMC Property Number, or Serial Number.');
        }
        setLookupFeedback('No matching active device.');
        return;
      }
      cacheDevice(nextDevice);
      hydrateForm(nextDevice);
      setMode('update');
      setLookupFeedback(`Loaded ${resolveRespiratoryEffectiveAssetTag(nextDevice) || nextDevice.assetTag}`);
      Keyboard.dismiss();
      const nextLogs = demo
        ? getDemoEquipmentLogs(demoMode.state, getRespiratoryDocumentId(nextDevice), 15)
        : await loadRespiratoryLogs(getRespiratoryDocumentId(nextDevice), 15);
      if (requestId === deviceRequestRef.current) setLogs(nextLogs);
    } catch (error: any) {
      if (lastDeviceLookupRef.current === normalized) lastDeviceLookupRef.current = '';
      console.log('Respiratory device load error:', error);
      if (!options.silentNotFound) Alert.alert('Load failed', error?.message || 'Could not load this device.');
      setLookupFeedback('Lookup failed.');
    } finally {
      if (requestId === deviceRequestRef.current) setLoading(false);
    }
  }

  async function handleScan(result: any) {
    if (scanLockedRef.current) return;
    const data = String(result?.data || '').trim();
    if (!data) return;
    scanLockedRef.current = true;
    setScannerOpen(false);
    Vibration.vibrate(55);
    if (scannerTarget === 'search') {
      skipNextSearchAutoRef.current = true;
      setSearchText(data);
      await runSearch(data);
      return;
    }
    skipNextUpdateAutoRef.current = true;
    setManualAssetTag(data);
      await loadDevice(data, { force: true });
  }

  async function openScanner(target: ScannerTarget = 'update') {
    if (!permission?.granted) {
      const response = await requestPermission();
      if (!response.granted) {
        Alert.alert('Camera permission needed', 'Allow camera access to scan equipment barcodes. You can still enter the number manually.');
        return;
      }
    }
    scanLockedRef.current = false;
    setScannerTarget(target);
    setScannerOpen(true);
  }

  async function runSearch(value = searchText, options: { silent?: boolean } = {}) {
    const q = value.trim();
    if (!q) {
      if (!options.silent) Alert.alert('Search needed', 'Enter an Asset Tag, serial, type, status, location, store, or Soiled Room.');
      return;
    }
    const normalized = q.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    if (options.silent && lastSearchRef.current === normalized) return;
    lastSearchRef.current = normalized;
    const requestId = ++searchRequestRef.current;
    try {
      setLoading(true);
      const page = demo
        ? { rows: searchDemoEquipment(demoMode.state, q, 25), cursor: null, hasMore: false }
        : await searchRespiratoryDevices(q, 25);
      if (requestId !== searchRequestRef.current) return;
      setResults(page.rows);
      setResultCursor(page.cursor);
      setHasMoreResults(page.hasMore);
      setSearched(true);
    } catch (error: any) {
      if (lastSearchRef.current === normalized) lastSearchRef.current = '';
      console.log('Respiratory search error:', error);
      if (!options.silent) Alert.alert('Search failed', error?.message || 'Could not search respiratory equipment.');
    } finally {
      if (requestId === searchRequestRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (mode !== 'update') return;
    if (skipNextUpdateAutoRef.current) {
      skipNextUpdateAutoRef.current = false;
      return;
    }
    const value = manualAssetTag.trim();
    if (!value) {
      deviceRequestRef.current += 1;
      lastDeviceLookupRef.current = '';
      hydrateForm(null);
      setLogs([]);
      setLookupFeedback('');
      setLoading(false);
      return;
    }
    if (value.length < 3) {
      setLookupFeedback('');
      return;
    }
    const timer = setTimeout(() => void loadDevice(value, { silentNotFound: true }), 450);
    return () => clearTimeout(timer);
  }, [manualAssetTag, mode]);

  useEffect(() => {
    if (mode !== 'search') return;
    if (skipNextSearchAutoRef.current) {
      skipNextSearchAutoRef.current = false;
      return;
    }
    const value = searchText.trim();
    if (!value) {
      searchRequestRef.current += 1;
      lastSearchRef.current = '';
      setResults([]);
      setSearched(false);
      setLoading(false);
      return;
    }
    if (value.length < 2) {
      setResults([]);
      setSearched(false);
      return;
    }
    const timer = setTimeout(() => void runSearch(value, { silent: true }), 400);
    return () => clearTimeout(timer);
  }, [searchText, mode]);

  async function handleOcrConfirm(value: { serialNumber: string; model: string }) {
    skipNextUpdateAutoRef.current = true;
    setManualAssetTag(value.serialNumber);
    await loadDevice(value.serialNumber, { force: true });
  }

  async function loadMoreResults() {
    const q = searchText.trim();
    if (!q || !resultCursor || loadingMore) return;
    if (demo) return;
    try {
      setLoadingMore(true);
      const page = await loadMoreRespiratoryDevices(q, resultCursor, 25);
      setResults((current) => [...current, ...page.rows]);
      setResultCursor(page.cursor);
      setHasMoreResults(page.hasMore);
    } catch (error: any) {
      console.log('Respiratory load more error:', error);
      Alert.alert('Load failed', error?.message || 'Could not load more devices.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function loadReport() {
    try {
      setLoading(true);
      const page = demo
        ? { rows: searchDemoEquipment(demoMode.state, '', 25), cursor: null, hasMore: false }
        : await loadRespiratoryReportPage(25, null);
      setReportRows(page.rows);
      setReportCursor(page.cursor);
      setHasMoreReport(page.hasMore);
      setMode('report');
    } catch (error: any) {
      console.log('Respiratory report error:', error);
      Alert.alert('Report failed', error?.message || 'Could not load the current report.');
    } finally {
      setLoading(false);
    }
  }

  async function loadMoreReport() {
    if (!reportCursor || loadingMoreReport) return;
    if (demo) return;
    try {
      setLoadingMoreReport(true);
      const page = await loadRespiratoryReportPage(25, reportCursor);
      setReportRows((current) => [...current, ...page.rows]);
      setReportCursor(page.cursor);
      setHasMoreReport(page.hasMore);
    } catch (error: any) {
      Alert.alert('Load failed', error?.message || 'Could not load more report rows.');
    } finally {
      setLoadingMoreReport(false);
    }
  }

  async function openReadiness() {
    try {
      setLoadingReadiness(true);
      const rows = demo
        ? getDemoEquipmentReadiness(demoMode.state)
        : await loadRespiratoryReadiness();
      setReadinessRows(rows);
      setReadinessDetail(null);
      setReadinessDevices([]);
      setReadinessCursor(null);
      setHasMoreReadinessDevices(false);
      setMode('readiness');
    } catch (error: any) {
      console.log('Respiratory readiness error:', error);
      Alert.alert('Readiness failed', error?.message || 'Could not load equipment readiness.');
    } finally {
      setLoadingReadiness(false);
    }
  }

  async function openReadinessDetail(row: RespiratoryReadinessRow, group: ReadinessGroup, label: string) {
    if (!row || loadingReadinessDevices) return;
    try {
      setLoadingReadinessDevices(true);
      setReadinessDetail({ row, group, label });
      setReadinessDevices([]);
      setReadinessCursor(null);
      setHasMoreReadinessDevices(false);
      const page = demo
        ? { rows: getDemoReadinessDevices(demoMode.state, row.deviceTypeId, group, 25), cursor: null, hasMore: false }
        : await loadRespiratoryReadinessDevices(row.deviceTypeId, group, 25, null);
      setReadinessDevices(page.rows);
      setReadinessCursor(page.cursor);
      setHasMoreReadinessDevices(page.hasMore);
    } catch (error: any) {
      Alert.alert('Load failed', error?.message || 'Could not load readiness devices.');
    } finally {
      setLoadingReadinessDevices(false);
    }
  }

  function closeReadinessSheet() {
    setReadinessDetail(null);
    setReadinessDevices([]);
    setReadinessCursor(null);
    setHasMoreReadinessDevices(false);
  }

  async function openReadinessDevice(item: RespiratoryDevice) {
    closeReadinessSheet();
    await loadDevice(getRespiratoryDocumentId(item), { force: true });
  }

  async function loadMoreReadinessDevices() {
    if (!readinessDetail || !readinessCursor || loadingReadinessDevices) return;
    if (demo) return;
    try {
      setLoadingReadinessDevices(true);
      const page = await loadRespiratoryReadinessDevices(readinessDetail.row.deviceTypeId, readinessDetail.group, 25, readinessCursor);
      setReadinessDevices((current) => [...current, ...page.rows]);
      setReadinessCursor(page.cursor);
      setHasMoreReadinessDevices(page.hasMore);
    } catch (error: any) {
      Alert.alert('Load failed', error?.message || 'Could not load more readiness devices.');
    } finally {
      setLoadingReadinessDevices(false);
    }
  }

  async function exportReport() {
    if (!canExport || exportingReport) return;
    if (demo) {
      Alert.alert('Demo mode', 'Demo equipment report prepared locally.');
      return;
    }
    try {
      setExportingReport(true);
      await exportRespiratoryReportExcel();
    } catch (error: any) {
      Alert.alert('Export failed', error?.message || 'Could not export the respiratory equipment report.');
    } finally {
      setExportingReport(false);
    }
  }

  async function saveUpdate() {
    if (!device || saving || !canUpdate) return;
    if (!statusId) {
      Alert.alert('Status required', 'Choose the new device status.');
      return;
    }
    if (targetType === 'store' && !storeId) {
      Alert.alert('Store required', 'Choose the new store for this status.');
      return;
    }
    if (targetType === 'location' && !locationId) {
      Alert.alert('Location required', 'Choose the new bed/location for this status.');
      return;
    }
    if (targetType === 'soiledRoom' && !soiledRoomId) {
      Alert.alert('Soiled Room required', 'Choose the new Soiled Room for this status.');
      return;
    }
    if (targetType === 'none' && selectedStatus?.id === 'missing' && !notes.trim()) {
      Alert.alert('Notes required', 'Add a note for Missing devices.');
      return;
    }

    try {
      setSaving(true);
      const keepLastKnownLocation = selectedStatus?.id === 'missing';
      const patch: Partial<RespiratoryDevice> = {
        statusId,
        statusName: selectedStatus?.label || '',
        locationType: keepLastKnownLocation ? device.locationType || '' : targetType,
        locationId: keepLastKnownLocation ? device.locationId || null : targetType === 'location' ? locationId : null,
        locationName: keepLastKnownLocation ? device.locationName || '' : targetType === 'location' ? selectedLocation?.label || '' : '',
        storeId: keepLastKnownLocation ? device.storeId || null : targetType === 'store' ? storeId : null,
        storeName: keepLastKnownLocation ? device.storeName || '' : targetType === 'store' ? selectedStore?.label || '' : '',
        soiledRoomId: keepLastKnownLocation ? device.soiledRoomId || null : targetType === 'soiledRoom' ? soiledRoomId : null,
        soiledRoomName: keepLastKnownLocation ? device.soiledRoomName || '' : targetType === 'soiledRoom' ? selectedSoiledRoom?.label || '' : '',
        notes: notes.trim(),
      };
      if (demo) {
        const documentId = getRespiratoryDocumentId(device);
        demoMode.dispatch({ type: 'update_equipment', documentId, patch: patch as any });
        const updatedDevice = { ...device, ...patch, updatedAt: demoMode.state.anchorIso };
        cacheDevice(updatedDevice);
        hydrateForm(updatedDevice);
        setLogs([
          {
            id: `DEMO-EQ-LOG-LOCAL-${documentId}`,
            action: 'status_update',
            before: device,
            after: updatedDevice,
            changedAt: demoMode.state.anchorIso,
            changedByName: user?.fullName || 'Demo Line Manager',
            changedByEmployeeId: user?.employeeId || 'DEMO-LM-0001',
            note: notes.trim(),
          },
          ...getDemoEquipmentLogs(demoMode.state, documentId, 14),
        ]);
        Alert.alert('Updated', 'Respiratory equipment location was updated.');
        return;
      }
      await updateRespiratoryDeviceStatus(getRespiratoryDocumentId(device), patch, user);
      Alert.alert('Updated', 'Respiratory equipment location was updated.');
      await loadDevice(getRespiratoryDocumentId(device), { force: true });
    } catch (error: any) {
      console.log('Respiratory update error:', error);
      Alert.alert('Update failed', error?.message || 'Could not update this device.');
    } finally {
      setSaving(false);
    }
  }

  if (!canView) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={ui.scroll}>
          <EquipmentHero navigation={navigation} mode={mode} setMode={setMode} />
          <EmptyBox title="Access restricted" subtitle="This tool is not available for your role." />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const statusCounts = reportRows.reduce((acc: Record<string, number>, row) => {
    const key = row.statusName || 'Not Set';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? Math.max(insets.top - 8, 0) : 0}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: Math.max(insets.bottom + 36, 96) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} showsVerticalScrollIndicator={false}>
          <EquipmentHero navigation={navigation} mode={mode} setMode={setMode} />

          {mode === 'menu' && (
            <AdaptiveGrid minItemWidth={148} maxColumns={2} gap={10} testID="equipment-tool-grid">
              <EquipmentMenuCard icon="barcode-outline" tone="coral" title="Update Device" subtitle="Scan, verify and update status or location." onPress={() => setMode('update')} />
              <EquipmentMenuCard icon="search-outline" tone="blue" title="Search Device" subtitle="Find by identifier, status or location." onPress={() => setMode('search')} />
              <EquipmentMenuCard icon="analytics-outline" tone="purple" title="Current Report" subtitle="Review the current device picture." onPress={loadReport} loading={loading} />
              <EquipmentMenuCard icon="speedometer-outline" tone="sage" title="Readiness" subtitle="See availability and attention states by type." onPress={openReadiness} loading={loadingReadiness} />
            </AdaptiveGrid>
          )}

          {mode === 'update' && (
            <>
              <PremiumCard>
                <Text style={s.blockTitle}>Update Device Location</Text>
                <Text style={s.blockSubtitle}>Scan or enter an Asset Tag, KFMC Property Number, or Serial Number. Lookup starts automatically.</Text>
                <View style={s.scanRow}>
                  <TouchableOpacity style={s.scanBtn} onPress={() => openScanner('update')} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
                    <Ionicons name="barcode-outline" size={22} color="#fff" />
                    <Text style={s.scanBtnText}>Scan</Text>
                  </TouchableOpacity>
                  <TextInput value={manualAssetTag} onChangeText={setManualAssetTag} onSubmitEditing={() => loadDevice(manualAssetTag)} placeholder="Asset Tag, Property No. or Serial" placeholderTextColor={colors.mutedText} autoCapitalize="characters" autoCorrect={false} returnKeyType="search" style={[s.input, { flex: 1, marginBottom: 0 }]} />
                </View>
                <TouchableOpacity style={s.ocrLookupBtn} onPress={() => setOcrOpen(true)} activeOpacity={0.88}>
                  <Ionicons name="scan-outline" size={20} color={colors.navy} />
                  <Text style={s.ocrLookupText}>Scan Metal Plate</Text>
                </TouchableOpacity>
                <View style={s.autoLookupState}>
                  {loading ? <ActivityIndicator color={colors.coral} size="small" /> : null}
                  {!!lookupFeedback && <Text style={s.autoLookupText}>{lookupFeedback}</Text>}
                </View>
              </PremiumCard>

              {!!device && (
                <PremiumCard>
                  <View style={s.deviceTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.deviceTitle}>{resolveRespiratoryEffectiveAssetTag(device) || device.assetTag}</Text>
                      <Text style={s.deviceMeta}>{device.deviceTypeName || 'Respiratory Device'}{device.model ? ` · ${device.model}` : ''}</Text>
                    </View>
                    <StatusPill label={device.statusName || 'Not Set'} />
                  </View>
                  {!!resolveRespiratoryOfficialAssetTag(device) && <FieldRow label="Official Asset Tag" value={resolveRespiratoryOfficialAssetTag(device)} />}
                  {!resolveRespiratoryOfficialAssetTag(device) && !!device.serialNumber && <FieldRow label="Identifier Source" value="Serial fallback" />}
                  {!!device.propertyNumber && <FieldRow label="KFMC Property Number" value={device.propertyNumber} />}
                  {!!device.serialNumber && <FieldRow label="Serial Number" value={device.serialNumber} />}
                  <FieldRow label="Current Status" value={device.statusName || 'Not Set'} />
                  <FieldRow label="Current Location" value={currentLocationLabel(device)} />
                  <FieldRow label="Last Updated" value={device.updatedAt ? formatDateTime(device.updatedAt) : 'Never'} />

                  <Text style={s.sectionMiniTitle}>New Status</Text>
                  <View style={s.statusGrid}>
                    {updateStatuses.map((row) => <StatusChip key={row.id} row={row} selected={statusId === row.id} onPress={() => { setStatusId(row.id); setLocationId(''); setStoreId(''); setSoiledRoomId(''); }} />)}
                  </View>

                  {!!selectedStatus && <Text style={s.newLocationTitle}>New Location</Text>}
                  {targetType === 'store' && <SearchableLookup title="Search stores" placeholder="Type store name or floor..." rows={lookups.stores} selectedId={storeId} onSelect={(row) => setStoreId(row.id)} onClear={() => setStoreId('')} emptyText="No stores found. Add stores from Profile > Operation." />}
                  {targetType === 'location' && <SearchableLookup title="Search beds / rooms" placeholder="Type room, bed, ward, or unit..." rows={lookups.locations} selectedId={locationId} onSelect={(row) => setLocationId(row.id)} onClear={() => setLocationId('')} />}
                  {targetType === 'soiledRoom' && <SearchableLookup title="Search Soiled Rooms" placeholder="Type Soiled Room name or floor..." rows={lookups.soiledRooms} selectedId={soiledRoomId} onSelect={(row) => setSoiledRoomId(row.id)} onClear={() => setSoiledRoomId('')} />}
                  {targetType === 'none' && selectedStatus && <Text style={s.helperText}>{selectedStatus.id === 'missing' ? 'Missing requires notes. No new location is required.' : 'No new location is required for this status.'}</Text>}

                  <TextInput value={notes} onChangeText={setNotes} placeholder={selectedStatus?.id === 'missing' ? 'Notes required for Missing' : 'Notes'} placeholderTextColor={colors.mutedText} style={[s.input, s.notesInput]} multiline />
                  {!canUpdate ? <EmptyBox title="View only" subtitle="Orientees can view and search, but cannot update devices." /> : (
                    <TouchableOpacity style={[s.primaryBtn, saving && { opacity: 0.65 }]} onPress={saveUpdate} disabled={saving} activeOpacity={0.88}>
                      {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Save Update</Text>}
                    </TouchableOpacity>
                  )}

                  <Text style={s.sectionMiniTitle}>Recent Logs</Text>
                  {logs.length ? logs.map((log) => (
                    <View key={log.id} style={s.logRow}>
                      <Text style={s.logTitle}>{logActionLabel(log.action)}</Text>
                      {!!logDetailText(log) && <Text style={s.logDetail}>{logDetailText(log)}</Text>}
                      <Text style={s.logMeta}>{log.changedByName || 'DutySync'} · {log.changedAt ? formatDateTime(log.changedAt) : ''}</Text>
                    </View>
                  )) : <Text style={s.helperText}>No recent logs for this device.</Text>}
                </PremiumCard>
              )}
            </>
          )}

          {mode === 'search' && (
            <PremiumCard>
              <Text style={s.blockTitle}>Search Device</Text>
              <Text style={s.blockSubtitle}>Results update automatically as you type or scan.</Text>
              <View style={s.searchRow}>
                <TouchableOpacity style={s.iconBtn} onPress={() => openScanner('search')} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
                  <Ionicons name="barcode-outline" size={22} color="#fff" />
                </TouchableOpacity>
                <TextInput value={searchText} onChangeText={setSearchText} onSubmitEditing={() => runSearch(searchText)} placeholder="Asset Tag, serial, property, type, status, location..." placeholderTextColor={colors.mutedText} autoCorrect={false} returnKeyType="search" style={[s.input, { flex: 1, marginBottom: 0 }]} />
                {!!searchText && <TouchableOpacity style={s.clearSearchBtn} onPress={() => setSearchText('')} activeOpacity={0.88}><Ionicons name="close" size={20} color={colors.navy} /></TouchableOpacity>}
              </View>
              {loading && <ActivityIndicator color={colors.coral} style={{ marginTop: 12 }} />}
              {results.length ? (
                <>
                  {results.map((row) => (
                    <TouchableOpacity key={getRespiratoryDocumentId(row)} style={s.resultRow} activeOpacity={0.88} onPress={() => loadDevice(getRespiratoryDocumentId(row), { force: true })}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.resultTitle}>{resolveRespiratoryEffectiveAssetTag(row) || row.assetTag}{row.propertyNumber ? ` · ${row.propertyNumber}` : ''}</Text>
                        <Text style={s.resultMeta}>{row.deviceTypeName || 'Device'} · {row.statusName || 'Not Set'} · {currentLocationLabel(row)}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                    </TouchableOpacity>
                  ))}
                  {hasMoreResults && (
                    <TouchableOpacity style={s.loadMoreBtn} onPress={loadMoreResults} activeOpacity={0.88} disabled={loadingMore}>
                      {loadingMore ? <ActivityIndicator color={colors.navy} /> : <Text style={s.loadMoreText}>Load More</Text>}
                    </TouchableOpacity>
                  )}
                </>
              ) : <Text style={s.helperText}>{searched ? 'No devices found.' : 'Search results will appear here.'}</Text>}
            </PremiumCard>
          )}

          {mode === 'report' && (
            <PremiumCard>
              <View style={s.reportTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.blockTitle}>Current Report</Text>
                  <Text style={s.blockSubtitle}>Paged report.</Text>
                </View>
                {canExport ? (
                  <TouchableOpacity style={s.reportBtn} onPress={exportReport} disabled={exportingReport} activeOpacity={0.88}>
                    {exportingReport ? <ActivityIndicator color={colors.blue} /> : <Text style={s.reportBtnText}>Export Excel</Text>}
                  </TouchableOpacity>
                ) : null}
              </View>
              <AdaptiveGrid minItemWidth={94} maxColumns={3} gap={8} style={s.countGrid} testID="equipment-report-status-grid">
                {Object.entries(statusCounts).map(([label, count]) => (
                  <View key={label} style={s.countCard}>
                    <Text style={s.countNumber}>{count}</Text>
                    <Text style={s.countLabel} numberOfLines={2}>{label}</Text>
                  </View>
                ))}
              </AdaptiveGrid>
              {reportRows.map((row) => (
                <View key={getRespiratoryDocumentId(row)} style={s.reportRow}>
                  <Text style={s.reportTag}>{resolveRespiratoryEffectiveAssetTag(row) || row.assetTag}{row.propertyNumber ? ` · ${row.propertyNumber}` : ''}</Text>
                  <Text style={s.reportDevice}>{[row.deviceTypeName || 'Device', row.model].filter(Boolean).join(' / ')}</Text>
                  <Text style={s.reportMeta}>{row.statusName || 'Not Set'} · {currentLocationLabel(row)}</Text>
                </View>
              ))}
              {hasMoreReport ? (
                <TouchableOpacity style={s.loadMoreBtn} onPress={loadMoreReport} disabled={loadingMoreReport} activeOpacity={0.88}>
                  {loadingMoreReport ? <ActivityIndicator color={colors.coral} /> : <Text style={s.loadMoreText}>Load More</Text>}
                </TouchableOpacity>
              ) : null}
            </PremiumCard>
          )}

          {mode === 'readiness' && (
            <PremiumCard>
              <View style={s.reportTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.blockTitle}>Equipment Readiness</Text>
                </View>
                <TouchableOpacity style={s.reportBtn} onPress={openReadiness} disabled={loadingReadiness} activeOpacity={0.88}>
                  {loadingReadiness ? <ActivityIndicator color={colors.blue} /> : <Text style={s.reportBtnText}>Refresh</Text>}
                </TouchableOpacity>
              </View>
              {readinessRows.length ? readinessRows.map((row) => (
                <View key={row.deviceTypeId} style={s.readinessCard}>
                  <View style={s.readinessHeader}>
                    <Text style={s.readinessTitle}>{row.deviceTypeName}</Text>
                    <Text style={s.readinessTotal}>{row.total} active</Text>
                  </View>
                  <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.readinessGrid} testID={`equipment-readiness-${row.deviceTypeId}`}>
                    <ReadinessMetric label="Available" value={row.available} tone="available" onPress={() => openReadinessDetail(row, 'available', 'Available')} />
                    <ReadinessMetric label="In Use" value={row.inUse} tone="in-use" onPress={() => openReadinessDetail(row, 'in-use', 'In Use')} />
                    <ReadinessMetric label="Soiled/Cleaning" value={row.soiledCleaning} tone="in-cleaning" onPress={() => openReadinessDetail(row, 'soiled-cleaning', 'Soiled/Cleaning')} />
                    <ReadinessMetric label="Maintenance" value={row.maintenance} tone="maintenance" onPress={() => openReadinessDetail(row, 'maintenance', 'Maintenance')} />
                    <ReadinessMetric label="Missing" value={row.missing} tone="missing" onPress={() => openReadinessDetail(row, 'missing', 'Missing')} />
                  </AdaptiveGrid>
                </View>
              )) : <Text style={s.helperText}>No active non-retired equipment found.</Text>}

              {false && !!readinessDetail && (
                <View style={s.readinessDetailBox}>
                  <View style={s.readinessHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.readinessTitle}>{readinessDetail.row.deviceTypeName}</Text>
                      <Text style={s.helperText}>{readinessDetail.label} devices. Tap a device to open details.</Text>
                    </View>
                    <TouchableOpacity style={s.smallCloseBtn} onPress={() => { setReadinessDetail(null); setReadinessDevices([]); }} activeOpacity={0.88}>
                      <Ionicons name="close" size={20} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                  {loadingReadinessDevices ? <ActivityIndicator color={colors.coral} style={{ marginVertical: 12 }} /> : null}
                  {readinessDevices.map((item) => (
                    <TouchableOpacity key={getRespiratoryDocumentId(item)} style={s.resultRow} activeOpacity={0.88} onPress={() => loadDevice(getRespiratoryDocumentId(item), { force: true })}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.resultTitle}>{resolveRespiratoryEffectiveAssetTag(item) || item.assetTag}{item.propertyNumber ? ` · ${item.propertyNumber}` : ''}</Text>
                        <Text style={s.resultMeta}>{[item.deviceTypeName || 'Device', item.model].filter(Boolean).join(' / ')} · {currentLocationLabel(item)}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                    </TouchableOpacity>
                  ))}
                  {!loadingReadinessDevices && !readinessDevices.length ? <Text style={s.helperText}>No devices found for this readiness bucket.</Text> : null}
                  {hasMoreReadinessDevices ? (
                    <TouchableOpacity style={s.loadMoreBtn} onPress={loadMoreReadinessDevices} disabled={loadingReadinessDevices} activeOpacity={0.88}>
                      {loadingReadinessDevices ? <ActivityIndicator color={colors.coral} /> : <Text style={s.loadMoreText}>Load More</Text>}
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </PremiumCard>
          )}

        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={!!readinessDetail} transparent animationType="slide" onRequestClose={closeReadinessSheet}>
        <View style={s.readinessSheetBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeReadinessSheet}
            accessible={false}
          />
          {!!readinessDetail && (
            <View style={[s.readinessSheet, { paddingBottom: insets.bottom + 14 }]}>
              <View style={s.readinessSheetHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={s.readinessSheetTitle}>{readinessDetail.row.deviceTypeName} - {readinessDetail.label}</Text>
                  <Text style={s.readinessSheetSubtitle}>Tap a device to open details.</Text>
                </View>
                <TouchableOpacity style={s.readinessSheetCloseBtn} onPress={closeReadinessSheet} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              {loadingReadinessDevices && readinessDevices.length === 0 ? (
                <View style={s.readinessSheetState}>
                  <ActivityIndicator color={colors.coral} />
                  <Text style={s.readinessSheetSubtitle}>Loading devices...</Text>
                </View>
              ) : null}

              {!loadingReadinessDevices && readinessDevices.length === 0 ? (
                <View style={s.readinessSheetState}>
                  <Text style={s.readinessSheetEmpty}>No devices found for this readiness bucket.</Text>
                </View>
              ) : null}

              <ScrollView style={s.readinessSheetList} contentContainerStyle={s.readinessSheetContent} showsVerticalScrollIndicator={false}>
                {readinessDevices.map((item) => (
                  <TouchableOpacity key={getRespiratoryDocumentId(item)} style={s.readinessSheetRow} activeOpacity={0.88} onPress={() => openReadinessDevice(item)}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.readinessSheetRowTitle}>{resolveRespiratoryOfficialAssetTag(item) ? 'Asset Tag' : 'Serial fallback'}: {resolveRespiratoryEffectiveAssetTag(item) || item.assetTag}</Text>
                      {!!item.propertyNumber && <Text style={s.readinessSheetRowMeta}>KFMC Property Number: {item.propertyNumber}</Text>}
                      <Text style={s.readinessSheetRowMeta}>{[item.deviceTypeName || 'Device', item.model].filter(Boolean).join(' / ')}</Text>
                      <Text style={s.readinessSheetRowMeta}>Current Location: {currentLocationLabel(item)}</Text>
                      {!!item.updatedAt && <Text style={s.readinessSheetRowMeta}>Last Updated: {formatDateTime(item.updatedAt)}</Text>}
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                  </TouchableOpacity>
                ))}

                {hasMoreReadinessDevices ? (
                  <TouchableOpacity style={s.loadMoreBtn} onPress={loadMoreReadinessDevices} disabled={loadingReadinessDevices} activeOpacity={0.88}>
                    {loadingReadinessDevices ? <ActivityIndicator color={colors.coral} /> : <Text style={s.loadMoreText}>Load More</Text>}
                  </TouchableOpacity>
                ) : null}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => { scanLockedRef.current = false; setScannerOpen(false); }}>
        <View style={s.scannerScreen}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'code93', 'codabar', 'upc_a', 'upc_e', 'pdf417'] as any }} onBarcodeScanned={handleScan} />
          <TouchableOpacity style={[s.closeScanner, { top: insets.top + 12 }]} onPress={() => { scanLockedRef.current = false; setScannerOpen(false); }} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
            <Ionicons name="close" size={28} color={colors.text} />
          </TouchableOpacity>
          <View style={[s.scanHint, { bottom: insets.bottom + 24 }]}>
            <Text style={s.scanHintTitle}>{scannerTarget === 'search' ? 'Scan to Search' : 'Scan Device Identifier'}</Text>
            <Text style={s.scanHintText}>Scan an Asset Tag or KFMC Property Number. Serial barcodes are also supported.</Text>
          </View>
        </View>
      </Modal>
      <EquipmentPlateScannerModal visible={ocrOpen} onClose={() => setOcrOpen(false)} onConfirm={handleOcrConfirm} />
    </SafeAreaView>
  );
}

function Header({ navigation, title, subtitle, mode, setMode }: any) {
  const goBack = () => (mode === 'menu' ? goBackOrFallback(navigation, APP_HOME_FALLBACK) : setMode('menu'));
  return (
    <View style={s.headerRow}>
      <TouchableOpacity style={s.backBtn} onPress={goBack} activeOpacity={0.86} hitSlop={TAP_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={s.kicker}>DutySync</Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.subtitle}>{subtitle}</Text>
      </View>
    </View>
  );
}

function MenuCard({ icon, title, subtitle, onPress, loading }: any) {
  return (
    <TouchableOpacity style={s.menuCard} onPress={onPress} activeOpacity={0.88}>
      <View style={s.menuIcon}><Ionicons name={icon} size={24} color={colors.navy} /></View>
      <Text style={s.menuTitle}>{title}</Text>
      <Text style={s.menuSubtitle}>{subtitle}</Text>
      {loading ? <ActivityIndicator color={colors.coral} style={{ marginTop: 10 }} /> : null}
    </TouchableOpacity>
  );
}

function StatusPill({ label }: { label: string }) {
  const color = STATUS_COLORS[label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')] || { bg: colors.blueSoft, fg: colors.navy, border: colors.blueSoft };
  return <View style={[s.statusPill, { backgroundColor: color.bg, borderColor: color.border }]}><Text style={[s.statusPillText, { color: color.fg }]}>{label}</Text></View>;
}

function StatusChip({ row, selected, onPress }: { row: RespiratoryLookupItem; selected: boolean; onPress: () => void }) {
  const color = STATUS_COLORS[row.id] || { bg: '#fff', fg: colors.text, border: colors.lightBorder };
  return (
    <TouchableOpacity style={[s.statusChip, { borderColor: color.border, backgroundColor: selected ? color.bg : '#fff' }]} onPress={onPress} activeOpacity={0.88}>
      <Text style={[s.statusChipText, { color: selected ? color.fg : colors.text }]}>{row.label}</Text>
    </TouchableOpacity>
  );
}

function ReadinessMetric({ label, value, tone, onPress }: { label: string; value: number; tone: string; onPress?: () => void }) {
  const color = STATUS_COLORS[tone] || { bg: colors.cream, fg: colors.text, border: colors.lightBorder };
  return (
    <TouchableOpacity style={[s.readinessMetric, value <= 0 && { opacity: 0.55 }, { backgroundColor: color.bg, borderColor: color.border }]} onPress={value > 0 ? onPress : undefined} activeOpacity={0.88}>
      <Text style={[s.readinessMetricNumber, { color: color.fg }]}>{value}</Text>
      <Text style={[s.readinessMetricLabel, { color: color.fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  backBtn: { width: 56, height: 56, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3, lineHeight: 18 },
  menuGrid: { gap: 12 },
  menuCard: { borderRadius: 24, backgroundColor: '#fff', padding: 18, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  menuIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  menuTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  menuSubtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 18, marginTop: 6 },
  blockTitle: { color: colors.text, fontSize: 19, lineHeight: 24, fontWeight: '900', marginBottom: 5 },
  blockSubtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 18, marginBottom: 12 },
  scanRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  scanBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, flexDirection: 'row', gap: 8 },
  scanBtnText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  input: { minHeight: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '800', marginBottom: 10 },
  notesInput: { minHeight: 88, textAlignVertical: 'top', paddingTop: 14, marginTop: 10 },
  secondaryBtn: { minHeight: 50, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  secondaryBtnText: { color: colors.coral, fontSize: 14, fontWeight: '900' },
  primaryBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  deviceTop: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginBottom: 10 },
  deviceTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  deviceMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  statusPill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7 },
  statusPillText: { fontSize: 16, fontWeight: '900' },
  sectionMiniTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 16, marginBottom: 8 },
  statusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10 },
  statusChipText: { fontSize: 16, fontWeight: '900' },
  newLocationTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 18, marginBottom: 6 },
  lookupSearchBlock: { marginTop: 10 },
  choiceTitle: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 8 },
  selectedText: { color: colors.navy, fontSize: 13, fontWeight: '900', marginTop: 2 },
  selectedLookupRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, backgroundColor: colors.blueSoft, padding: 10, marginBottom: 8 },
  selectedLookupLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', textTransform: 'uppercase' },
  clearLookupBtn: { width: 34, height: 34, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  lookupInputRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 14 },
  lookupInput: { flex: 1, minHeight: 52, color: colors.text, fontSize: 14, fontWeight: '800' },
  lookupResult: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginTop: 8 },
  lookupResultOn: { borderColor: colors.navy, backgroundColor: colors.cream },
  lookupResultTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  lookupResultMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  helperText: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 18, marginTop: 10 },
  logRow: { backgroundColor: colors.cream, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.lightBorder, marginTop: 8 },
  logTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  logDetail: { color: colors.navy, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: 4 },
  logMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  autoLookupState: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  ocrLookupBtn: { minHeight: 48, borderRadius: 8, backgroundColor: colors.blueSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10 },
  ocrLookupText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  autoLookupText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  clearSearchBtn: { width: 44, height: 54, borderRadius: 18, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 54, height: 54, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingVertical: 10 },
  resultTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  resultMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  loadMoreBtn: { minHeight: 48, borderRadius: 16, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  loadMoreText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  reportTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reportBtn: { borderRadius: 16, backgroundColor: colors.blueSoft, paddingHorizontal: 14, paddingVertical: 10 },
  reportBtnText: { color: colors.blue, fontSize: 12, fontWeight: '900' },
  countGrid: { marginTop: 12, marginBottom: 10 },
  countCard: { width: '100%', minHeight: 82, borderRadius: 18, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 11, justifyContent: 'center' },
  countNumber: { color: colors.navy, fontSize: 21, lineHeight: 25, fontWeight: '900' },
  countLabel: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 3 },
  reportRow: { borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingVertical: 10 },
  reportTag: { color: colors.text, fontSize: 13, fontWeight: '900' },
  reportDevice: { color: colors.navy, fontSize: 13, fontWeight: '900', marginTop: 3 },
  reportMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 3 },
  readinessCard: { borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingTop: 14, marginTop: 14 },
  readinessHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  readinessTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '900' },
  readinessTotal: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  readinessGrid: {},
  readinessMetric: { width: '100%', minHeight: 82, borderRadius: 18, borderWidth: 1, padding: 10, justifyContent: 'center' },
  readinessMetricNumber: { fontSize: 21, lineHeight: 25, fontWeight: '900' },
  readinessMetricLabel: { fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 3 },
  readinessDetailBox: { marginTop: 16, borderRadius: 18, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 12 },
  smallCloseBtn: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  readinessSheetBackdrop: { flex: 1, backgroundColor: 'rgba(8,21,43,0.45)', justifyContent: 'flex-end' },
  readinessSheet: { maxHeight: '75%', backgroundColor: colors.cream2, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 14, ...shadow.soft },
  readinessSheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.08)' },
  readinessSheetTitle: { color: colors.text, fontSize: 20, fontWeight: '900', lineHeight: 25 },
  readinessSheetSubtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 18, marginTop: 4 },
  readinessSheetCloseBtn: { width: 46, height: 46, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  readinessSheetList: { marginTop: 6 },
  readinessSheetContent: { paddingBottom: 8 },
  readinessSheetState: { minHeight: 118, alignItems: 'center', justifyContent: 'center', gap: 8 },
  readinessSheetEmpty: { color: colors.mutedText, fontSize: 14, fontWeight: '800', textAlign: 'center', lineHeight: 20 },
  readinessSheetRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginTop: 10 },
  readinessSheetRowTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  readinessSheetRowMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: 3 },
  scannerScreen: { flex: 1, backgroundColor: '#000' },
  closeScanner: { position: 'absolute', right: 18, width: 54, height: 54, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  scanHint: { position: 'absolute', left: 22, right: 22, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.94)', padding: 16, alignItems: 'center' },
  scanHintTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  scanHintText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
});
