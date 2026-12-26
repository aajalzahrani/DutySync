import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import Ionicons from './icons/DutySyncIonicons';
import SemanticTextInput from './components/SemanticTextInput';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import React, { useEffect, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyBox, FieldRow, PremiumCard, useDutySyncUI } from './DutySyncUI';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import EquipmentPlateScannerModal from './components/EquipmentPlateScannerModal';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import { EquipmentIdentifierMatch, findEquipmentByUniversalIdentifier, normalizeEquipmentIdentifier } from './equipmentIdentifierUtils';
import { EquipmentLookupRow, EquipmentLookupState, clearEquipmentLookupState, createEquipmentLookupState, updateEquipmentLookupInput } from './equipmentLookupState';
import {
  RespiratoryDevice,
  RespiratoryImportPreview,
  RespiratoryLookupItem,
  RespiratoryLookupKind,
  canManageRespiratoryEquipment,
  commitRespiratoryImport,
  deactivateRespiratoryDevice,
  deactivateRespiratoryLookupItem,
  exportRespiratoryTemplate,
  getRespiratoryDocumentId,
  lookupRespiratoryDevices,
  resolveRespiratoryEffectiveAssetTag,
  resolveRespiratoryOfficialAssetTag,
  loadRespiratoryLookups,
  parseRespiratoryImportFile,
  saveRespiratoryDeviceMaster,
  saveRespiratoryLookupItem,
} from './respiratoryEquipmentService';

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

type LookupState = {
  deviceTypes: RespiratoryLookupItem[];
  statuses: RespiratoryLookupItem[];
  locations: RespiratoryLookupItem[];
  soiledRooms: RespiratoryLookupItem[];
  stores: RespiratoryLookupItem[];
};

const emptyLookups: LookupState = { deviceTypes: [], statuses: [], locations: [], soiledRooms: [], stores: [] };

const lookupLabels: Record<RespiratoryLookupKind, string> = {
  deviceTypes: 'Device Types',
  statuses: 'Statuses',
  locations: 'Locations',
  soiledRooms: 'Soiled Rooms',
  stores: 'Stores',
};

const blankDeviceForm: Partial<RespiratoryDevice> = { assetTag: '', officialAssetTag: '', propertyNumber: '', deviceTypeName: '', serialNumber: '', model: '', manufacturer: '', description: '', notes: '', active: true };

const blankLookup: Partial<RespiratoryLookupItem> = { id: '', label: '', active: true, sortOrder: 100, category: '', hospitalUnit: '', floor: '', ward: '', bed: '', notes: '' };

const UNIVERSAL_LOOKUP_PLACEHOLDER = 'Asset Tag or Serial Number or Property Number';

function matchLabel(match: EquipmentIdentifierMatch<RespiratoryDevice>) {
  if (match.source === 'official_asset_tag') return 'Asset Tag';
  if (match.source === 'property_number') return 'Property Number';
  if (match.source === 'serial_fallback') return 'Serial fallback';
  if (match.source === 'serial_number') return 'Serial Number';
  return 'Partial match';
}

export default function RespiratoryEquipmentAdminScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.equipmentAdmin);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const allowed = canManageRespiratoryEquipment(user?.role);
  const canMutate = allowed && !session.isViewAsActive;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookups, setLookups] = useState<LookupState>(emptyLookups);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [lookupsError, setLookupsError] = useState('');
  const [preview, setPreview] = useState<RespiratoryImportPreview | null>(null);
  const [lookupRows, setLookupRows] = useState<Record<EquipmentLookupRow, EquipmentLookupState<RespiratoryDevice>>>(() => ({
    row_1: createEquipmentLookupState<RespiratoryDevice>(),
    row_2: createEquipmentLookupState<RespiratoryDevice>(),
  }));
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<EquipmentLookupRow>('row_1');
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrTarget, setOcrTarget] = useState<EquipmentLookupRow>('row_1');
  const [activeLookupRow, setActiveLookupRow] = useState<EquipmentLookupRow>('row_1');
  const [deviceForm, setDeviceForm] = useState<Partial<RespiratoryDevice>>(blankDeviceForm);
  const [formDirty, setFormDirty] = useState(false);
  const lookupRowsRef = useRef(lookupRows);
  const lookupTimersRef = useRef<Record<EquipmentLookupRow, ReturnType<typeof setTimeout> | null>>({ row_1: null, row_2: null });
  const localDevicesRef = useRef<Map<string, RespiratoryDevice>>(new Map());
  const inFlightLookupRef = useRef<Map<string, Promise<ReturnType<typeof lookupRespiratoryDevices> extends Promise<infer R> ? R : never>>>(new Map());
  const scanLockedRef = useRef(false);
  const mutationLockedRef = useRef(false);
  const discardNavigationRef = useRef(false);
  const [lookupKind, setLookupKind] = useState<RespiratoryLookupKind>('deviceTypes');
  const [lookupForm, setLookupForm] = useState<Partial<RespiratoryLookupItem>>(blankLookup);

  useEffect(() => {
    lookupRowsRef.current = lookupRows;
  }, [lookupRows]);

  useEffect(() => () => {
    (Object.keys(lookupTimersRef.current) as EquipmentLookupRow[]).forEach((row) => {
      const timer = lookupTimersRef.current[row];
      if (timer) clearTimeout(timer);
    });
    scanLockedRef.current = false;
    mutationLockedRef.current = false;
  }, []);

  useEffect(() => {
    if (!allowed) return;
    void refreshLookups();
  }, [allowed]);

  useEffect(() => {
    if (!canMutate || !formDirty || !navigation?.addListener) return;
    const unsubscribe = navigation.addListener('beforeRemove', (event: any) => {
      if (discardNavigationRef.current) {
        discardNavigationRef.current = false;
        return;
      }
      event.preventDefault();
      Alert.alert('Discard changes?', 'This device has unsaved changes.', [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            discardNavigationRef.current = true;
            setFormDirty(false);
            if (event?.data?.action) navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
    return unsubscribe;
  }, [canMutate, formDirty, navigation]);

  async function refreshLookups() {
    try {
      setLoadingLookups(true);
      setLookupsError('');
      const rows: any = await loadRespiratoryLookups();
      setLookups({ ...emptyLookups, ...rows, stores: rows.stores || [] });
    } catch (error: any) {
      console.log('Respiratory admin lookups error:', error);
      setLookupsError(error?.message || 'Could not load equipment options.');
    } finally {
      setLoadingLookups(false);
    }
  }

  async function pickExcel() {
    try {
      setLoading(true);
      setPreview(null);
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const nextPreview = await parseRespiratoryImportFile(result.assets[0]);
      setPreview(nextPreview);
    } catch (error: any) {
      console.log('Respiratory import preview error:', error);
      Alert.alert('Preview failed', error?.message || 'Could not read this file.');
    } finally {
      setLoading(false);
    }
  }

  async function confirmImport() {
    if (!preview || saving || mutationLockedRef.current || !canMutate) return;
    if (preview.errors.length) {
      Alert.alert('Fix file first', 'The preview has errors that must be fixed before import.');
      return;
    }
    const deviceTypesOnlyImport = preview.mode === 'device_types';
    const importPrompt = deviceTypesOnlyImport
      ? `Update ${preview.deviceTypes.length} Device Types? No device master records, statuses, locations, stores, or soiled rooms will be changed.`
      : `Import ${preview.devices.length} respiratory equipment devices?`;
    Alert.alert('Confirm Import', importPrompt, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Import',
        onPress: async () => {
          if (mutationLockedRef.current) return;
          mutationLockedRef.current = true;
          try {
            setSaving(true);
            const result = await commitRespiratoryImport(preview, user);
            setPreview(null);
            await refreshLookups();
            Alert.alert(
              'Imported',
              deviceTypesOnlyImport
                ? `${result.lookups} Device Types updated. No device master records were changed.`
                : `${result.devices} devices processed. ${result.created} created, ${result.updated} updated.`,
            );
          } catch (error: any) {
            console.log('Respiratory import commit error:', error);
            Alert.alert('Import failed', error?.message || 'Could not import respiratory equipment.');
          } finally {
            mutationLockedRef.current = false;
            setSaving(false);
          }
        },
      },
    ]);
  }

  function setLookupRow(row: EquipmentLookupRow, updater: (state: EquipmentLookupState<RespiratoryDevice>) => EquipmentLookupState<RespiratoryDevice>) {
    setLookupRows((current) => {
      const next = { ...current, [row]: updater(current[row]) };
      lookupRowsRef.current = next;
      return next;
    });
  }

  function cacheDevices(matches: EquipmentIdentifierMatch<RespiratoryDevice>[]) {
    matches.forEach(({ device }) => {
      const key = getRespiratoryDocumentId(device) || resolveRespiratoryEffectiveAssetTag(device);
      if (key) localDevicesRef.current.set(key, device);
    });
  }

  function selectLookupMatch(row: EquipmentLookupRow, match: EquipmentIdentifierMatch<RespiratoryDevice>) {
    cacheDevices([match]);
    setActiveLookupRow(row);
    setDeviceForm(match.device);
    setFormDirty(false);
    Keyboard.dismiss();
  }

  async function runLookup(row: EquipmentLookupRow, rawValue: string, options: { immediate?: boolean } = {}) {
    const normalized = normalizeEquipmentIdentifier(rawValue);
    if (!normalized) return null;
    const startState = lookupRowsRef.current[row];
    if (!options.immediate && startState.lastSearchedIdentifier === normalized) return null;
    const requestSequence = startState.requestSequence + 1;
    setLookupRow(row, (state) => ({
      ...state,
      raw: rawValue,
      normalized,
      loading: true,
      error: '',
      noResult: false,
      lastSearchedIdentifier: normalized,
      requestSequence,
    }));

    try {
      const localMatches = findEquipmentByUniversalIdentifier(Array.from(localDevicesRef.current.values()), normalized);
      let result;
      if (localMatches.length) {
        result = { identifier: normalized, matches: localMatches, authoritativeRead: false };
      } else {
        let request = inFlightLookupRef.current.get(normalized);
        if (!request) {
          request = lookupRespiratoryDevices(normalized, Array.from(localDevicesRef.current.values()));
          inFlightLookupRef.current.set(normalized, request);
          const cleanup = () => {
            if (inFlightLookupRef.current.get(normalized) === request) inFlightLookupRef.current.delete(normalized);
          };
          void request.then(cleanup, cleanup);
        }
        result = await request;
      }
      if (lookupRowsRef.current[row].requestSequence > requestSequence) return result;
      cacheDevices(result.matches);
      setLookupRow(row, (state) => ({
        ...state,
        loading: false,
        matches: result.matches,
        noResult: result.matches.length === 0,
        error: '',
      }));
      if (result.matches.length === 1) selectLookupMatch(row, result.matches[0]);
      return result;
    } catch (error: any) {
      if (lookupRowsRef.current[row].requestSequence <= requestSequence) {
        setLookupRow(row, (state) => ({ ...state, loading: false, matches: [], noResult: false, error: error?.message || 'Lookup failed.' }));
      }
      return null;
    }
  }

  function clearLookupRow(row: EquipmentLookupRow) {
    const applyClear = () => {
      const timer = lookupTimersRef.current[row];
      if (timer) clearTimeout(timer);
      lookupTimersRef.current[row] = null;
      const rowDeviceIds = new Set(lookupRowsRef.current[row].matches.map(({ device }) => getRespiratoryDocumentId(device)));
      const currentDeviceId = getRespiratoryDocumentId(deviceForm);
      const otherRow: EquipmentLookupRow = row === 'row_1' ? 'row_2' : 'row_1';
      const otherHasCurrent = lookupRowsRef.current[otherRow].matches.some(({ device }) => getRespiratoryDocumentId(device) === currentDeviceId);
      setLookupRow(row, (state) => clearEquipmentLookupState(state));
      if (activeLookupRow === row && currentDeviceId && rowDeviceIds.has(currentDeviceId) && !otherHasCurrent) {
        setDeviceForm(blankDeviceForm);
        setFormDirty(false);
      }
    };

    if (activeLookupRow === row && formDirty) {
      Alert.alert('Discard unsaved changes?', 'This device has unsaved manual changes.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: applyClear },
      ]);
      return;
    }
    applyClear();
  }

  function changeLookupInput(row: EquipmentLookupRow, rawValue: string) {
    if (!rawValue) {
      clearLookupRow(row);
      return;
    }
    const timer = lookupTimersRef.current[row];
    if (timer) clearTimeout(timer);
    const nextState = updateEquipmentLookupInput(lookupRowsRef.current[row], rawValue);
    setLookupRow(row, () => nextState);
    const localMatches = findEquipmentByUniversalIdentifier(Array.from(localDevicesRef.current.values()), rawValue);
    if (localMatches.length) {
      void runLookup(row, rawValue, { immediate: true });
      return;
    }
    if (nextState.normalized.length < 3) return;
    lookupTimersRef.current[row] = setTimeout(() => void runLookup(row, rawValue), 400);
  }

  function closeScanner() {
    scanLockedRef.current = false;
    setScannerOpen(false);
  }

  async function openScanner(target: EquipmentLookupRow) {
    if (!permission?.granted) {
      const response = await requestPermission();
      if (!response.granted) {
        Alert.alert('Camera access required', 'Allow camera access or enter the identifier manually.');
        return;
      }
    }
    scanLockedRef.current = false;
    setScannerTarget(target);
    setScannerOpen(true);
  }

  async function handleScan(result: any) {
    if (scanLockedRef.current) return;
    const data = String(result?.data || '').trim();
    if (!data) return;
    scanLockedRef.current = true;
    setScannerOpen(false);
    Vibration.vibrate(60);
    const timer = lookupTimersRef.current[scannerTarget];
    if (timer) clearTimeout(timer);
    setLookupRow(scannerTarget, (state) => updateEquipmentLookupInput(state, data));
    await runLookup(scannerTarget, data, { immediate: true });
  }

  async function handleOcrConfirm(value: { serialNumber: string; model: string }) {
    const row = ocrTarget;
    const timer = lookupTimersRef.current[row];
    if (timer) clearTimeout(timer);
    lookupTimersRef.current[row] = null;
    setLookupRow(row, (state) => updateEquipmentLookupInput(state, value.serialNumber));
    const result = await runLookup(row, value.serialNumber, { immediate: true });
    if (result && result.matches.length === 0 && canMutate) {
      setActiveLookupRow(row);
      setDeviceForm({ ...blankDeviceForm, serialNumber: value.serialNumber, model: value.model });
      setFormDirty(true);
    }
  }

  function editDeviceField(field: keyof RespiratoryDevice, value: any) {
    if (!canMutate) return;
    setDeviceForm((current) => ({ ...current, [field]: value }));
    setFormDirty(true);
  }

  function startNewDevice(row: EquipmentLookupRow) {
    if (!canMutate) return;
    setActiveLookupRow(row);
    setDeviceForm(blankDeviceForm);
    setFormDirty(false);
  }

  async function saveDevice() {
    if (saving || mutationLockedRef.current || !canMutate) return;
    mutationLockedRef.current = true;
    try {
      setSaving(true);
      await saveRespiratoryDeviceMaster(deviceForm, user);
      setFormDirty(false);
      Alert.alert('Saved', 'Device master data was saved.');
      await refreshLookups();
      const identifier = lookupRowsRef.current[activeLookupRow].raw || resolveRespiratoryEffectiveAssetTag(deviceForm);
      if (identifier) await runLookup(activeLookupRow, identifier, { immediate: true });
    } catch (error: any) {
      Alert.alert('Save failed', error?.message || 'Could not save device master data.');
    } finally {
      mutationLockedRef.current = false;
      setSaving(false);
    }
  }

  async function confirmDeactivateDevice() {
    if (!canMutate || saving || mutationLockedRef.current) return;
    const tag = getRespiratoryDocumentId(deviceForm);
    if (!tag) return;
    Alert.alert('Retire Device', `Retire ${tag}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Retire',
        style: 'destructive',
        onPress: async () => {
          if (mutationLockedRef.current) return;
          mutationLockedRef.current = true;
          try {
            setSaving(true);
            await deactivateRespiratoryDevice(tag, user);
            setDeviceForm(blankDeviceForm);
            setFormDirty(false);
            Alert.alert('Retired', 'Device was retired and hidden from operational screens.');
          } catch (error: any) {
            Alert.alert('Retire failed', error?.message || 'Could not retire this device.');
          } finally {
            mutationLockedRef.current = false;
            setSaving(false);
          }
        },
      },
    ]);
  }

  async function saveLookup() {
    if (!String(lookupForm.label || '').trim() || saving || mutationLockedRef.current || !canMutate) return;
    mutationLockedRef.current = true;
    try {
      setSaving(true);
      await saveRespiratoryLookupItem(lookupKind, lookupForm, user);
      setLookupForm(blankLookup);
      await refreshLookups();
    } catch (error: any) {
      Alert.alert('Save failed', error?.message || 'Could not save this option.');
    } finally {
      mutationLockedRef.current = false;
      setSaving(false);
    }
  }

  async function confirmDeactivateLookup(item: RespiratoryLookupItem) {
    if (!canMutate || saving || mutationLockedRef.current) return;
    Alert.alert('Deactivate Option', `Deactivate ${item.label}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: async () => {
          if (mutationLockedRef.current) return;
          mutationLockedRef.current = true;
          try {
            setSaving(true);
            await deactivateRespiratoryLookupItem(lookupKind, item.id, user);
            await refreshLookups();
          } catch (error: any) {
            Alert.alert('Deactivate failed', error?.message || 'Could not deactivate this option.');
          } finally {
            mutationLockedRef.current = false;
            setSaving(false);
          }
        },
      },
    ]);
  }


  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: Math.max(insets.bottom + 36, 96) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <Header navigation={navigation} preview={session.isViewAsActive} />
          <EmptyBox title="Access restricted" subtitle="This section is available to Operation and Owner roles." />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const currentLookupRows = lookups[lookupKind] || [];

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? Math.max(insets.top - 8, 0) : 0}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: Math.max(insets.bottom + 36, 96) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} showsVerticalScrollIndicator={false}>
          <Header navigation={navigation} preview={session.isViewAsActive} />
          {session.isViewAsActive ? <EmptyBox title="Preview mode" subtitle="Equipment changes are disabled while using View As." /> : null}
          {loadingLookups ? <View style={s.lookupLoadState}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" /><Text style={s.searchFeedback}>Loading equipment options...</Text></View> : null}
          {!!lookupsError ? (
            <View style={s.lookupLoadError}>
              <Text style={s.errorText}>{lookupsError}</Text>
              <TouchableOpacity style={s.softBtnCompact} onPress={() => void refreshLookups()} activeOpacity={0.88}><Text style={s.softBtnText}>Retry</Text></TouchableOpacity>
            </View>
          ) : null}

          <PremiumCard>
            <Text style={s.blockTitle}>Bulk Import</Text>
            <Text style={s.blockSubtitle}>Full Equipment template or Device Types-only bulk update.</Text>
            <View style={s.buttonRow}>
              <TouchableOpacity style={s.softBtn} onPress={exportRespiratoryTemplate} activeOpacity={0.88}>
                <Text style={s.softBtnText}>Download Template</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.primaryBtnSmall, !canMutate && { opacity: 0.5 }]} onPress={pickExcel} disabled={!canMutate} activeOpacity={0.88}>
                <Text style={s.primaryBtnText}>Upload Excel</Text>
              </TouchableOpacity>
            </View>
            {loading && <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 12 }} />}
            {!!preview && (
              <View style={s.previewBox}>
                <FieldRow label="File" value={preview.fileName} />
                <FieldRow label="Mode" value={preview.mode === 'device_types' ? 'Device Types Only' : preview.mode === 'template' ? 'Template' : 'Legacy'} />
                {preview.mode !== 'device_types' ? <FieldRow label="Devices" value={preview.devices.length} /> : null}
                <FieldRow label="Device Types" value={preview.deviceTypes.length} />
                {preview.mode !== 'device_types' ? <FieldRow label="Statuses" value={preview.statuses.length} /> : null}
                {preview.mode !== 'device_types' ? <FieldRow label="Locations" value={preview.locations.length} /> : null}
                {preview.mode !== 'device_types' ? <FieldRow label="Soiled Rooms" value={preview.soiledRooms.length} /> : null}
                {preview.mode !== 'device_types' ? <FieldRow label="Stores" value={(preview as any).stores?.length || 0} /> : null}
                {preview.errors.map((error) => <Text key={error} style={s.errorText}>{error}</Text>)}
                {preview.warnings.map((warning) => <Text key={warning} style={s.warningText}>{warning}</Text>)}
                <TouchableOpacity style={[s.primaryBtn, (saving || !!preview.errors.length || !canMutate) && { opacity: 0.6 }]} onPress={confirmImport} disabled={saving || !!preview.errors.length || !canMutate} activeOpacity={0.88}>
                  {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Confirm Import</Text>}
                </TouchableOpacity>
              </View>
            )}
          </PremiumCard>

          <PremiumCard>
            <Text style={s.blockTitle}>Device Master</Text>
            <Text style={s.blockSubtitle}>Find by Asset Tag, Serial, or Property Number.</Text>
            {(['row_1', 'row_2'] as EquipmentLookupRow[]).map((row, index) => {
              const state = lookupRows[row];
              return (
                <View key={row} style={[s.universalLookup, activeLookupRow === row && s.universalLookupActive]}>
                  <Text style={s.lookupRowLabel}>Lookup {index + 1}</Text>
                  <View style={s.searchRow}>
                    <TextInput
                      value={state.raw}
                      onChangeText={(value) => changeLookupInput(row, value)}
                      placeholder={UNIVERSAL_LOOKUP_PLACEHOLDER}
                      placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      style={[s.input, { flex: 1, marginBottom: 0 }]}
                    />
                    {!!state.raw && (
                      <TouchableOpacity style={s.clearIdentifierBtn} onPress={() => clearLookupRow(row)} activeOpacity={0.88} accessibilityLabel={`Clear lookup ${index + 1}`}>
                        <Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={s.iconBtn} onPress={() => openScanner(row)} activeOpacity={0.88} accessibilityLabel={`Scan lookup ${index + 1}`}>
                      <Ionicons name="barcode-outline" size={22} color="#fff" />
                    </TouchableOpacity>
                  </View>
                  {state.loading ? <View style={s.lookupStatus}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" /><Text style={s.searchFeedback}>Searching...</Text></View> : null}
                  {state.noResult ? (
                    <View style={s.noResultRow}>
                      <Text style={s.noResultText}>No device found</Text>
                      <TouchableOpacity style={s.retryBtn} onPress={() => void runLookup(row, state.raw, { immediate: true })} activeOpacity={0.88}>
                        <Ionicons name="refresh" size={18} color={appearanceColor(colors.navy, 'text')} />
                      </TouchableOpacity>
                      {canMutate ? (
                        <TouchableOpacity style={s.newDeviceBtn} onPress={() => startNewDevice(row)} activeOpacity={0.88}>
                          <Text style={s.newDeviceText}>New Device</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                  {!!state.error ? <Text style={s.errorText}>{state.error}</Text> : null}
                  {state.matches.length === 1 ? (
                    <TouchableOpacity style={s.matchRow} onPress={() => selectLookupMatch(row, state.matches[0])} activeOpacity={0.88}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.matchTitle}>{resolveRespiratoryEffectiveAssetTag(state.matches[0].device) || 'Device'}</Text>
                        <Text style={s.matchMeta}>Matched by {matchLabel(state.matches[0])}</Text>
                      </View>
                      <Ionicons name="checkmark-circle" size={22} color={appearanceColor(colors.navy, 'text')} />
                    </TouchableOpacity>
                  ) : null}
                  {state.matches.length > 1 ? (
                    <View style={s.conflictBox}>
                      <Text style={s.conflictTitle}>Multiple devices match. Select one.</Text>
                      {state.matches.map((match) => {
                        const item = match.device;
                        return (
                          <TouchableOpacity key={getRespiratoryDocumentId(item)} style={s.conflictRow} onPress={() => selectLookupMatch(row, match)} activeOpacity={0.88}>
                            <Text style={s.matchTitle}>{resolveRespiratoryEffectiveAssetTag(item) || 'Missing identifier'}</Text>
                            <Text style={s.matchMeta}>{[item.propertyNumber, item.serialNumber, item.deviceTypeName, item.model, item.statusName, item.locationName || item.storeName || item.soiledRoomName].filter(Boolean).join(' / ')}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <TouchableOpacity style={s.ocrButton} onPress={() => { setOcrTarget(activeLookupRow); setOcrOpen(true); }} activeOpacity={0.88}>
              <Ionicons name="scan-outline" size={21} color={appearanceColor(colors.navy, 'text')} />
              <Text style={s.ocrButtonText}>Read metal plate</Text>
            </TouchableOpacity>

            <Text style={s.sectionLabel}>Device fields</Text>
            <TextInput editable={canMutate} value={resolveRespiratoryOfficialAssetTag(deviceForm)} onChangeText={(value) => editDeviceField('officialAssetTag', value)} placeholder="Official Asset Tag" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} autoCapitalize="characters" autoCorrect={false} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.propertyNumber || '')} onChangeText={(value) => editDeviceField('propertyNumber', value)} placeholder="Property Number" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} autoCapitalize="characters" autoCorrect={false} style={s.input} />
            {!resolveRespiratoryOfficialAssetTag(deviceForm) && !!String(deviceForm.serialNumber || '').trim() && <Text style={s.fallbackText}>Serial fallback: this device has no official Asset Tag. The Serial Number remains stored only in the Serial Number field.</Text>}
            <TextInput editable={canMutate} value={String(deviceForm.deviceTypeName || '')} onChangeText={(value) => editDeviceField('deviceTypeName', value)} placeholder="Device Type" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.model || '')} onChangeText={(value) => editDeviceField('model', value)} placeholder="Model" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.serialNumber || '')} onChangeText={(value) => editDeviceField('serialNumber', value)} placeholder="Serial Number" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.manufacturer || '')} onChangeText={(value) => editDeviceField('manufacturer', value)} placeholder="Manufacturer" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.description || '')} onChangeText={(value) => editDeviceField('description', value)} placeholder="Description" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            <TextInput editable={canMutate} value={String(deviceForm.notes || '')} onChangeText={(value) => editDeviceField('notes', value)} placeholder="Notes" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={[s.input, s.notesInput]} multiline />
            {!!getRespiratoryDocumentId(deviceForm) && (
              <View style={s.loadedDetails}>
                <FieldRow label="Status" value={deviceForm.statusName || 'Not Set'} />
                <FieldRow label="Location" value={deviceForm.locationName || deviceForm.storeName || deviceForm.soiledRoomName || 'Not Set'} />
              </View>
            )}
            {canMutate ? (
              <>
                <View style={s.buttonRow}>
                  <TouchableOpacity style={[s.softBtn, deviceForm.active === false && s.inactiveBtn]} onPress={() => editDeviceField('active', deviceForm.active === false ? true : false)} activeOpacity={0.88}>
                    <Text style={s.softBtnText}>{deviceForm.active === false ? 'Inactive' : 'Active'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.primaryBtnSmall, saving && { opacity: 0.65 }]} onPress={saveDevice} disabled={saving} activeOpacity={0.88}>
                    {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Save Device</Text>}
                  </TouchableOpacity>
                </View>
                {!!getRespiratoryDocumentId(deviceForm) && (
                  <TouchableOpacity style={s.dangerBtn} onPress={confirmDeactivateDevice} disabled={saving} activeOpacity={0.88}>
                    <Text style={s.dangerBtnText}>Retire Device</Text>
                  </TouchableOpacity>
                )}
              </>
            ) : null}
          </PremiumCard>

          <PremiumCard>
            <Text style={s.blockTitle}>Lookup Lists</Text>
            <Text style={s.blockSubtitle}>Manage operational options.</Text>
            <View style={s.kindWrap}>
              {(Object.keys(lookupLabels) as RespiratoryLookupKind[]).map((kind) => (
                <TouchableOpacity key={kind} style={[s.kindChip, lookupKind === kind && s.kindChipOn]} onPress={() => { setLookupKind(kind); setLookupForm(blankLookup); }} activeOpacity={0.88}>
                  <Text style={[s.kindText, lookupKind === kind && s.kindTextOn]}>{lookupLabels[kind]}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput editable={canMutate} value={String(lookupForm.label || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, label: value }))} placeholder={`${lookupLabels[lookupKind]} name`} placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            {lookupKind === 'deviceTypes' && <TextInput editable={canMutate} value={String(lookupForm.category || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, category: value }))} placeholder="Category" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />}
            {(lookupKind === 'locations' || lookupKind === 'soiledRooms' || lookupKind === 'stores') && (
              <>
                <TextInput editable={canMutate} value={String(lookupForm.hospitalUnit || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, hospitalUnit: value }))} placeholder="Hospital/Unit" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
                <TextInput editable={canMutate} value={String(lookupForm.floor || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, floor: value }))} placeholder="Floor" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
              </>
            )}
            {lookupKind === 'locations' && (
              <>
                <TextInput editable={canMutate} value={String(lookupForm.ward || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, ward: value }))} placeholder="Ward" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
                <TextInput editable={canMutate} value={String(lookupForm.bed || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, bed: value }))} placeholder="Bed" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
              </>
            )}
            <SemanticTextInput editable={canMutate} semanticType="number" minimum={0} step={1} value={String(lookupForm.sortOrder || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, sortOrder: Number(value) || 100 }))} placeholder="Sort Order" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} keyboardType="numeric" style={s.input} />
            <TextInput editable={canMutate} value={String(lookupForm.notes || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, notes: value }))} placeholder="Notes" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.input} />
            {canMutate ? (
              <View style={s.buttonRow}>
                <TouchableOpacity style={s.softBtn} onPress={() => setLookupForm(blankLookup)} activeOpacity={0.88}><Text style={s.softBtnText}>Clear</Text></TouchableOpacity>
                <TouchableOpacity style={s.primaryBtnSmall} onPress={saveLookup} disabled={saving} activeOpacity={0.88}><Text style={s.primaryBtnText}>Save Option</Text></TouchableOpacity>
              </View>
            ) : null}
            {currentLookupRows.map((item) => (
              <View key={item.id} style={s.lookupRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lookupText}>{item.label}</Text>
                  {!![item.hospitalUnit, item.floor, item.ward, item.bed, item.category].filter(Boolean).length && <Text style={s.lookupMeta}>{[item.category, item.hospitalUnit, item.floor, item.ward, item.bed].filter(Boolean).join(' / ')}</Text>}
                </View>
                {canMutate ? (
                  <>
                    <TouchableOpacity onPress={() => setLookupForm(item)} hitSlop={TAP_HIT_SLOP} style={s.rowIcon}><Ionicons name="create-outline" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
                    <TouchableOpacity onPress={() => confirmDeactivateLookup(item)} hitSlop={TAP_HIT_SLOP} style={s.rowIcon}><Ionicons name="trash-outline" size={20} color={appearanceColor(colors.red, 'danger')} /></TouchableOpacity>
                  </>
                ) : null}
              </View>
            ))}
          </PremiumCard>

        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={closeScanner}>
        <View style={s.scannerScreen}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'code93', 'codabar', 'upc_a', 'upc_e', 'pdf417'] as any }} onBarcodeScanned={handleScan} />
          <TouchableOpacity style={[s.closeScanner, { top: insets.top + 12 }]} onPress={closeScanner} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
            <Ionicons name="close" size={28} color={appearanceColor(colors.text, 'text')} />
          </TouchableOpacity>
          <View style={[s.scanHint, { bottom: insets.bottom + 24 }]}>
            <Text style={s.scanHintTitle}>Scan identifier</Text>
            <Text style={s.scanHintText}>Asset Tag, Property Number, or Serial.</Text>
          </View>
        </View>
      </Modal>
      <EquipmentPlateScannerModal visible={ocrOpen} onClose={() => setOcrOpen(false)} onConfirm={handleOcrConfirm} />
    </SafeAreaView>
  );
}

function Header({ navigation, preview }: { navigation: any; preview?: boolean }) {
  return (
    <ProfileJourneyHero
      title="Respiratory Equipment"
      subtitle="Devices, identifiers, lookups and imports."
      eyebrow="EQUIPMENT ADMINISTRATION"
      kind="operation"
      tone="teal"
      onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
      preview={preview}
    />
  );
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  backBtn: { width: 56, height: 56, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3, lineHeight: 18 },
  blockTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 6 },
  blockSubtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 18, marginBottom: 12 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  softBtn: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  inactiveBtn: { backgroundColor: colors.redSoft },
  softBtnCompact: { minHeight: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  softBtnText: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  primaryBtnSmall: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primaryBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  previewBox: { marginTop: 14, borderRadius: 18, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 12 },
  errorText: { color: colors.red, fontSize: 12, fontWeight: '800', marginTop: 8 },
  warningText: { color: colors.amber, fontSize: 12, fontWeight: '800', marginTop: 8 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  searchFeedback: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  lookupLoadState: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.cream },
  lookupLoadError: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10, padding: 12, borderRadius: 16, backgroundColor: colors.redSoft, borderWidth: 1, borderColor: 'rgba(180,35,24,0.12)' },
  universalLookup: { borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', borderRadius: 8, padding: 10, marginBottom: 10 },
  universalLookupActive: { borderColor: colors.navy },
  lookupRowLabel: { color: colors.text, fontSize: 12, fontWeight: '900', marginBottom: 7 },
  clearIdentifierBtn: { width: 44, height: 52, borderRadius: 8, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center' },
  lookupStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  noResultText: { color: colors.mutedText, fontSize: 12, fontWeight: '900', marginTop: 8 },
  noResultRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  retryBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center' },
  newDeviceBtn: { minHeight: 36, borderRadius: 8, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  newDeviceText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.lightBorder, marginTop: 9, paddingTop: 9 },
  matchTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  matchMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 3 },
  conflictBox: { borderTopWidth: 1, borderTopColor: colors.lightBorder, marginTop: 9, paddingTop: 9 },
  conflictTitle: { color: colors.red, fontSize: 12, fontWeight: '900', marginBottom: 4 },
  conflictRow: { backgroundColor: colors.cream, borderRadius: 8, padding: 10, marginTop: 6 },
  ocrButton: { minHeight: 50, borderRadius: 8, backgroundColor: colors.blueSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 14 },
  ocrButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  sectionLabel: { color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 9 },
  loadedDetails: { borderRadius: 8, backgroundColor: colors.cream, padding: 10, marginBottom: 10 },
  fallbackText: { color: colors.navy, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: -2, marginBottom: 10 },
  input: { minHeight: 52, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, color: colors.text, paddingHorizontal: 14, fontSize: 14, fontWeight: '800', marginBottom: 10 },
  notesInput: { minHeight: 82, textAlignVertical: 'top', paddingTop: 14 },
  iconBtn: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  dangerBtn: { minHeight: 50, borderRadius: 18, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  dangerBtnText: { color: colors.red, fontSize: 14, fontWeight: '900' },
  kindWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  kindChip: { borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, paddingVertical: 9 },
  kindChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  kindText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  kindTextOn: { color: '#fff' },
  lookupRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingVertical: 10, gap: 8 },
  lookupText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  lookupMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 3 },
  rowIcon: { width: 34, height: 34, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
  reportHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reportRow: { borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingVertical: 10 },
  reportTag: { color: colors.text, fontSize: 14, fontWeight: '900' },
  reportMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  scannerScreen: { flex: 1, backgroundColor: '#000' },
  closeScanner: { position: 'absolute', right: 18, width: 54, height: 54, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  scanHint: { position: 'absolute', left: 22, right: 22, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.94)', padding: 16, alignItems: 'center' },
  scanHintTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  scanHintText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
});
