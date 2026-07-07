import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyBox, FieldRow, PremiumCard, ui } from './DutySyncUI';
import { colors, shadow } from './theme';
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
  getRespiratoryDevice,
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

const blankLookup: Partial<RespiratoryLookupItem> = { id: '', label: '', active: true, sortOrder: 100, category: '', hospitalUnit: '', floor: '', ward: '', bed: '', notes: '' };

export default function RespiratoryEquipmentAdminScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const allowed = canManageRespiratoryEquipment(user?.role);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookups, setLookups] = useState<LookupState>(emptyLookups);
  const [preview, setPreview] = useState<RespiratoryImportPreview | null>(null);
  const [assetSearch, setAssetSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [deviceForm, setDeviceForm] = useState<Partial<RespiratoryDevice>>({ assetTag: '', propertyNumber: '', deviceTypeName: '', serialNumber: '', model: '', manufacturer: '', description: '', notes: '', active: true });
  const [lookupKind, setLookupKind] = useState<RespiratoryLookupKind>('deviceTypes');
  const [lookupForm, setLookupForm] = useState<Partial<RespiratoryLookupItem>>(blankLookup);

  useEffect(() => {
    if (!allowed) return;
    void refreshLookups();
  }, [allowed]);

  async function refreshLookups() {
    try {
      const rows: any = await loadRespiratoryLookups();
      setLookups({ ...emptyLookups, ...rows, stores: rows.stores || [] });
    } catch (error) {
      console.log('Respiratory admin lookups error:', error);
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
    if (!preview || saving) return;
    if (preview.errors.length) {
      Alert.alert('Fix file first', 'The preview has errors that must be fixed before import.');
      return;
    }
    Alert.alert('Confirm Import', `Import ${preview.devices.length} respiratory equipment devices?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Import',
        onPress: async () => {
          try {
            setSaving(true);
            const result = await commitRespiratoryImport(preview, user);
            setPreview(null);
            await refreshLookups();
            Alert.alert('Imported', `${result.devices} devices processed. ${result.created} created, ${result.updated} updated.`);
          } catch (error: any) {
            console.log('Respiratory import commit error:', error);
            Alert.alert('Import failed', error?.message || 'Could not import respiratory equipment.');
          } finally {
            setSaving(false);
          }
        },
      },
    ]);
  }

  async function openScanner() {
    if (!permission?.granted) {
      const response = await requestPermission();
      if (!response.granted) {
        Alert.alert('Camera permission needed', 'Allow camera access to scan equipment asset tags or KFMC property numbers. You can still enter the Asset Tag manually.');
        return;
      }
    }
    setScannerOpen(true);
  }

  async function handleScan(result: any) {
    const data = String(result?.data || '').trim();
    if (!data) return;
    setScannerOpen(false);
    setAssetSearch(data);
    setDeviceForm((prev) => ({ ...prev, assetTag: data }));
  }

  async function searchDevice() {
    if (!assetSearch.trim()) return;
    try {
      setLoading(true);
      const found = await getRespiratoryDevice(assetSearch);
      if (!found) {
        Alert.alert('Not found', 'No active device was found for this Asset Tag or KFMC Property Number. You can still create it below.');
        setDeviceForm((prev) => ({ ...prev, assetTag: assetSearch.trim().toUpperCase() }));
        return;
      }
      setDeviceForm(found);
    } catch (error: any) {
      Alert.alert('Search failed', error?.message || 'Could not load the device.');
    } finally {
      setLoading(false);
    }
  }

  async function saveDevice() {
    if (saving) return;
    try {
      setSaving(true);
      await saveRespiratoryDeviceMaster(deviceForm, user);
      setAssetSearch(String(deviceForm.assetTag || ''));
      Alert.alert('Saved', 'Device master data was saved.');
      await refreshLookups();
    } catch (error: any) {
      Alert.alert('Save failed', error?.message || 'Could not save device master data.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeactivateDevice() {
    const tag = String(deviceForm.assetTag || '').trim();
    if (!tag) return;
    Alert.alert('Retire Device', `Retire ${tag}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Retire',
        style: 'destructive',
        onPress: async () => {
          try {
            setSaving(true);
            await deactivateRespiratoryDevice(tag, user);
            setDeviceForm({ assetTag: '', propertyNumber: '', deviceTypeName: '', serialNumber: '', model: '', manufacturer: '', description: '', notes: '', active: true });
            Alert.alert('Retired', 'Device was retired and hidden from operational screens.');
          } catch (error: any) {
            Alert.alert('Retire failed', error?.message || 'Could not retire this device.');
          } finally {
            setSaving(false);
          }
        },
      },
    ]);
  }

  async function saveLookup() {
    if (!String(lookupForm.label || '').trim() || saving) return;
    try {
      setSaving(true);
      await saveRespiratoryLookupItem(lookupKind, lookupForm, user);
      setLookupForm(blankLookup);
      await refreshLookups();
    } catch (error: any) {
      Alert.alert('Save failed', error?.message || 'Could not save this option.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeactivateLookup(item: RespiratoryLookupItem) {
    Alert.alert('Deactivate Option', `Deactivate ${item.label}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: async () => {
          await deactivateRespiratoryLookupItem(lookupKind, item.id, user);
          await refreshLookups();
        },
      },
    ]);
  }


  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: Math.max(insets.bottom + 36, 96) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <Header navigation={navigation} />
          <EmptyBox title="Access restricted" subtitle="This section is available to Operation and Owner roles." />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const currentLookupRows = lookups[lookupKind] || [];

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? Math.max(insets.top - 8, 0) : 0}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: Math.max(insets.bottom + 36, 96) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
          <Header navigation={navigation} />

          <PremiumCard>
            <Text style={s.blockTitle}>Bulk Import</Text>
            <Text style={s.blockSubtitle}>Preview the Excel file before any write is made. Template now includes Stores.</Text>
            <View style={s.buttonRow}>
              <TouchableOpacity style={s.softBtn} onPress={exportRespiratoryTemplate} activeOpacity={0.88}>
                <Text style={s.softBtnText}>Download Template</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.primaryBtnSmall} onPress={pickExcel} activeOpacity={0.88}>
                <Text style={s.primaryBtnText}>Upload Excel</Text>
              </TouchableOpacity>
            </View>
            {loading && <ActivityIndicator color={colors.coral} style={{ marginTop: 12 }} />}
            {!!preview && (
              <View style={s.previewBox}>
                <FieldRow label="File" value={preview.fileName} />
                <FieldRow label="Mode" value={preview.mode === 'template' ? 'Template' : 'Legacy'} />
                <FieldRow label="Devices" value={preview.devices.length} />
                <FieldRow label="Device Types" value={preview.deviceTypes.length} />
                <FieldRow label="Statuses" value={preview.statuses.length} />
                <FieldRow label="Locations" value={preview.locations.length} />
                <FieldRow label="Soiled Rooms" value={preview.soiledRooms.length} />
                <FieldRow label="Stores" value={(preview as any).stores?.length || 0} />
                {preview.errors.map((error) => <Text key={error} style={s.errorText}>{error}</Text>)}
                {preview.warnings.map((warning) => <Text key={warning} style={s.warningText}>{warning}</Text>)}
                <TouchableOpacity style={[s.primaryBtn, (saving || !!preview.errors.length) && { opacity: 0.6 }]} onPress={confirmImport} disabled={saving || !!preview.errors.length} activeOpacity={0.88}>
                  {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Confirm Import</Text>}
                </TouchableOpacity>
              </View>
            )}
          </PremiumCard>

          <PremiumCard>
            <Text style={s.blockTitle}>Device Master</Text>
            <Text style={s.blockSubtitle}>Add, edit, correct, scan, or retire devices by Asset Tag or KFMC Property Number.</Text>
            <View style={s.searchRow}>
              <TouchableOpacity style={s.iconBtn} onPress={openScanner} activeOpacity={0.88}><Ionicons name="barcode-outline" size={22} color="#fff" /></TouchableOpacity>
              <TextInput value={assetSearch} onChangeText={setAssetSearch} placeholder="Asset Tag or KFMC Property No." placeholderTextColor={colors.mutedText} autoCapitalize="characters" style={[s.input, { flex: 1, marginBottom: 0 }]} />
              <TouchableOpacity style={s.iconBtn} onPress={searchDevice} activeOpacity={0.88}><Ionicons name="search" size={22} color="#fff" /></TouchableOpacity>
            </View>
            <TextInput value={String(deviceForm.assetTag || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, assetTag: value }))} placeholder="Asset Tag" placeholderTextColor={colors.mutedText} autoCapitalize="characters" style={s.input} />
            <TextInput value={String(deviceForm.propertyNumber || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, propertyNumber: value }))} placeholder="KFMC Property Number" placeholderTextColor={colors.mutedText} autoCapitalize="characters" style={s.input} />
            <TextInput value={String(deviceForm.deviceTypeName || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, deviceTypeName: value }))} placeholder="Device Type" placeholderTextColor={colors.mutedText} style={s.input} />
            <TextInput value={String(deviceForm.model || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, model: value }))} placeholder="Model" placeholderTextColor={colors.mutedText} style={s.input} />
            <TextInput value={String(deviceForm.serialNumber || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, serialNumber: value }))} placeholder="Serial Number" placeholderTextColor={colors.mutedText} style={s.input} />
            <TextInput value={String(deviceForm.manufacturer || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, manufacturer: value }))} placeholder="Manufacturer" placeholderTextColor={colors.mutedText} style={s.input} />
            <TextInput value={String(deviceForm.description || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, description: value }))} placeholder="Description" placeholderTextColor={colors.mutedText} style={s.input} />
            <TextInput value={String(deviceForm.notes || '')} onChangeText={(value) => setDeviceForm((prev) => ({ ...prev, notes: value }))} placeholder="Notes" placeholderTextColor={colors.mutedText} style={[s.input, s.notesInput]} multiline />
            <View style={s.buttonRow}>
              <TouchableOpacity style={[s.softBtn, deviceForm.active === false && s.inactiveBtn]} onPress={() => setDeviceForm((prev) => ({ ...prev, active: prev.active === false ? true : false }))} activeOpacity={0.88}>
                <Text style={s.softBtnText}>{deviceForm.active === false ? 'Inactive' : 'Active'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.primaryBtnSmall, saving && { opacity: 0.65 }]} onPress={saveDevice} disabled={saving} activeOpacity={0.88}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Save Device</Text>}
              </TouchableOpacity>
            </View>
            {!!deviceForm.assetTag && (
              <TouchableOpacity style={s.dangerBtn} onPress={confirmDeactivateDevice} disabled={saving} activeOpacity={0.88}>
                <Text style={s.dangerBtnText}>Retire Device</Text>
              </TouchableOpacity>
            )}
          </PremiumCard>

          <PremiumCard>
            <Text style={s.blockTitle}>Lookup Lists</Text>
            <Text style={s.blockSubtitle}>Add or edit values. Deactivate only when the option should be hidden.</Text>
            <View style={s.kindWrap}>
              {(Object.keys(lookupLabels) as RespiratoryLookupKind[]).map((kind) => (
                <TouchableOpacity key={kind} style={[s.kindChip, lookupKind === kind && s.kindChipOn]} onPress={() => { setLookupKind(kind); setLookupForm(blankLookup); }} activeOpacity={0.88}>
                  <Text style={[s.kindText, lookupKind === kind && s.kindTextOn]}>{lookupLabels[kind]}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput value={String(lookupForm.label || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, label: value }))} placeholder={`${lookupLabels[lookupKind]} name`} placeholderTextColor={colors.mutedText} style={s.input} />
            {lookupKind === 'deviceTypes' && <TextInput value={String(lookupForm.category || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, category: value }))} placeholder="Category" placeholderTextColor={colors.mutedText} style={s.input} />}
            {(lookupKind === 'locations' || lookupKind === 'soiledRooms' || lookupKind === 'stores') && (
              <>
                <TextInput value={String(lookupForm.hospitalUnit || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, hospitalUnit: value }))} placeholder="Hospital/Unit" placeholderTextColor={colors.mutedText} style={s.input} />
                <TextInput value={String(lookupForm.floor || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, floor: value }))} placeholder="Floor" placeholderTextColor={colors.mutedText} style={s.input} />
              </>
            )}
            {lookupKind === 'locations' && (
              <>
                <TextInput value={String(lookupForm.ward || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, ward: value }))} placeholder="Ward" placeholderTextColor={colors.mutedText} style={s.input} />
                <TextInput value={String(lookupForm.bed || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, bed: value }))} placeholder="Bed" placeholderTextColor={colors.mutedText} style={s.input} />
              </>
            )}
            <TextInput value={String(lookupForm.sortOrder || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, sortOrder: Number(value) || 100 }))} placeholder="Sort Order" placeholderTextColor={colors.mutedText} keyboardType="numeric" style={s.input} />
            <TextInput value={String(lookupForm.notes || '')} onChangeText={(value) => setLookupForm((prev) => ({ ...prev, notes: value }))} placeholder="Notes" placeholderTextColor={colors.mutedText} style={s.input} />
            <View style={s.buttonRow}>
              <TouchableOpacity style={s.softBtn} onPress={() => setLookupForm(blankLookup)} activeOpacity={0.88}><Text style={s.softBtnText}>Clear</Text></TouchableOpacity>
              <TouchableOpacity style={s.primaryBtnSmall} onPress={saveLookup} activeOpacity={0.88}><Text style={s.primaryBtnText}>Save Option</Text></TouchableOpacity>
            </View>
            {currentLookupRows.map((item) => (
              <View key={item.id} style={s.lookupRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lookupText}>{item.label}</Text>
                  {!![item.hospitalUnit, item.floor, item.ward, item.bed, item.category].filter(Boolean).length && <Text style={s.lookupMeta}>{[item.category, item.hospitalUnit, item.floor, item.ward, item.bed].filter(Boolean).join(' / ')}</Text>}
                </View>
                <TouchableOpacity onPress={() => setLookupForm(item)} hitSlop={TAP_HIT_SLOP} style={s.rowIcon}><Ionicons name="create-outline" size={20} color={colors.navy} /></TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDeactivateLookup(item)} hitSlop={TAP_HIT_SLOP} style={s.rowIcon}><Ionicons name="trash-outline" size={20} color={colors.red} /></TouchableOpacity>
              </View>
            ))}
          </PremiumCard>

        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={s.scannerScreen}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'code93', 'codabar', 'upc_a', 'upc_e', 'pdf417'] as any }} onBarcodeScanned={handleScan} />
          <TouchableOpacity style={[s.closeScanner, { top: insets.top + 12 }]} onPress={() => setScannerOpen(false)} activeOpacity={0.88} hitSlop={TAP_HIT_SLOP}>
            <Ionicons name="close" size={28} color={colors.text} />
          </TouchableOpacity>
          <View style={[s.scanHint, { bottom: insets.bottom + 24 }]}>
            <Text style={s.scanHintTitle}>Scan Asset Tag or Property Number</Text>
            <Text style={s.scanHintText}>Place either barcode inside the frame.</Text>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Header({ navigation }: any) {
  return (
    <View style={s.headerRow}>
      <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.86} hitSlop={TAP_HIT_SLOP}>
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={s.kicker}>DutySync</Text>
        <Text style={s.title}>Respiratory Equipment</Text>
        <Text style={s.subtitle}>Manage devices, lists, stores, and Excel imports</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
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
