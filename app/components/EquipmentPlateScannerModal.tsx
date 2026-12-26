import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import Ionicons from '../icons/DutySyncIonicons';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useRef, useState } from 'react';
import { TextInput } from './AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { parseEquipmentOcrText } from '../equipmentOcr';
import { colors } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onConfirm: (value: { serialNumber: string; model: string }) => void | Promise<void>;
};

export default function EquipmentPlateScannerModal({ visible, onClose, onConfirm }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.equipmentScanner);
  const s = appearance.styles;
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const captureLockedRef = useRef(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [imageUri, setImageUri] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [model, setModel] = useState('');
  const [serialChoices, setSerialChoices] = useState<string[]>([]);
  const [modelChoices, setModelChoices] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) return;
    captureLockedRef.current = false;
    setCameraReady(false);
    setTorch(false);
    setProcessing(false);
    setConfirming(false);
    setImageUri('');
    setSerialNumber('');
    setModel('');
    setSerialChoices([]);
    setModelChoices([]);
    if (!permission?.granted) void requestPermission();
  }, [visible]);

  async function capture() {
    if (!cameraReady || processing || captureLockedRef.current || !cameraRef.current) return;
    captureLockedRef.current = true;
    try {
      setProcessing(true);
      const picture = await cameraRef.current.takePictureAsync({ quality: 0.9, skipProcessing: false });
      if (!picture?.uri) throw new Error('The camera did not return an image.');
      setImageUri(picture.uri);
      const recognized = await TextRecognition.recognize(picture.uri);
      const parsed = parseEquipmentOcrText(recognized.text);
      const nextSerials = parsed.serialCandidates.map((candidate) => candidate.value);
      const nextModels = parsed.modelCandidates.map((candidate) => candidate.value);
      setSerialChoices(nextSerials);
      setModelChoices(nextModels);
      setSerialNumber(nextSerials.length === 1 ? nextSerials[0] : '');
      setModel(nextModels.length === 1 ? nextModels[0] : '');
    } catch (error: any) {
      Alert.alert('Couldn’t read identifier', error?.message || 'Retake or enter it manually.');
      captureLockedRef.current = false;
      setImageUri('');
    } finally {
      setProcessing(false);
    }
  }

  function retake() {
    captureLockedRef.current = false;
    setImageUri('');
    setSerialNumber('');
    setModel('');
    setSerialChoices([]);
    setModelChoices([]);
  }

  async function confirm() {
    if (confirming) return;
    const serial = serialNumber.trim();
    if (!serial) {
      Alert.alert('Serial Number required', 'Select or enter the Serial Number.');
      return;
    }
    try {
      setConfirming(true);
      await onConfirm({ serialNumber: serial, model: model.trim() });
      onClose();
    } catch (error: any) {
      Alert.alert('Search failed', error?.message || 'Could not search this identifier.');
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.screen}>
        {!imageUri ? (
          <>
            {permission?.granted ? (
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torch}
                onCameraReady={() => setCameraReady(true)}
              />
            ) : (
              <View style={s.centerState}>
                <Ionicons name="camera-outline" size={42} color="#fff" />
                <Text style={s.stateText}>Camera access required.</Text>
                <TouchableOpacity style={s.lightButton} onPress={() => requestPermission()} activeOpacity={0.88}>
                  <Text style={s.lightButtonText}>Allow Camera</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={[s.topBar, { top: insets.top + 10 }]}>
              <TouchableOpacity style={s.iconButton} onPress={onClose} activeOpacity={0.88} accessibilityLabel="Close metal plate scanner">
                <Ionicons name="close" size={26} color={colors.text} />
              </TouchableOpacity>
              <TouchableOpacity style={[s.iconButton, torch && s.iconButtonOn]} onPress={() => setTorch((value) => !value)} activeOpacity={0.88} accessibilityLabel="Toggle torch">
                <Ionicons name={torch ? 'flash' : 'flash-outline'} size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <View style={[s.capturePanel, { paddingBottom: insets.bottom + 18 }]}>
              <Text style={s.captureTitle}>Scan Metal Plate</Text>
              <Text style={s.captureSubtitle}>Keep Serial Number and Model inside the frame.</Text>
              <TouchableOpacity style={[s.captureButton, (!cameraReady || processing) && s.disabled]} onPress={capture} disabled={!cameraReady || processing} activeOpacity={0.88}>
                {processing ? <ActivityIndicator color="#fff" /> : <Ionicons name="camera" size={28} color="#fff" />}
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <ScrollView style={s.review} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
            <View style={s.reviewHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.reviewTitle}>Review plate</Text>
                <Text style={s.reviewSubtitle}>Verify before search. Nothing is saved automatically.</Text>
              </View>
              <TouchableOpacity style={s.reviewClose} onPress={onClose} activeOpacity={0.88}><Ionicons name="close" size={23} color={colors.text} /></TouchableOpacity>
            </View>
            <Image source={{ uri: imageUri }} style={s.preview} resizeMode="contain" />

            <Text style={s.fieldLabel}>Serial Number</Text>
            <TextInput value={serialNumber} onChangeText={setSerialNumber} placeholder="Enter or select Serial Number" placeholderTextColor={colors.mutedText} autoCapitalize="characters" autoCorrect={false} style={s.input} />
            <View style={s.choiceWrap}>
              {serialChoices.map((value) => (
                <TouchableOpacity key={value} style={[s.choice, serialNumber === value && s.choiceOn]} onPress={() => setSerialNumber(value)} activeOpacity={0.88}>
                  <Text style={[s.choiceText, serialNumber === value && s.choiceTextOn]}>{value}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.fieldLabel}>Model</Text>
            <TextInput value={model} onChangeText={setModel} placeholder="Optional Model" placeholderTextColor={colors.mutedText} autoCapitalize="characters" autoCorrect={false} style={s.input} />
            <View style={s.choiceWrap}>
              {modelChoices.map((value) => (
                <TouchableOpacity key={value} style={[s.choice, model === value && s.choiceOn]} onPress={() => setModel(value)} activeOpacity={0.88}>
                  <Text style={[s.choiceText, model === value && s.choiceTextOn]}>{value}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {!serialChoices.length ? <Text style={s.noCandidate}>No clear Serial Number. Enter it or retake.</Text> : null}
            <View style={s.actionRow}>
              <TouchableOpacity style={s.retakeButton} onPress={retake} activeOpacity={0.88}><Text style={s.retakeText}>Retake</Text></TouchableOpacity>
              <TouchableOpacity style={[s.confirmButton, confirming && s.disabled]} onPress={confirm} disabled={confirming} activeOpacity={0.88}>{confirming ? <ActivityIndicator color="#fff" /> : <Text style={s.confirmText}>Confirm and Search</Text>}</TouchableOpacity>
            </View>
            </ScrollView>
          </KeyboardAvoidingView>
        )}
      </View>
    </Modal>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#050A12' },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 14 },
  stateText: { color: '#fff', fontSize: 14, fontWeight: '800', textAlign: 'center', lineHeight: 20 },
  lightButton: { minHeight: 48, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  lightButtonText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  topBar: { position: 'absolute', left: 18, right: 18, flexDirection: 'row', justifyContent: 'space-between' },
  iconButton: { width: 50, height: 50, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center' },
  iconButtonOn: { backgroundColor: '#FFE3A8' },
  capturePanel: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,10,18,0.86)', padding: 18, alignItems: 'center' },
  captureTitle: { color: '#fff', fontSize: 18, fontWeight: '900' },
  captureSubtitle: { color: '#D7DEE8', fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: 5, lineHeight: 18 },
  captureButton: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  disabled: { opacity: 0.5 },
  review: { flex: 1, backgroundColor: '#F7F9FC' },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  reviewTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  reviewSubtitle: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 },
  reviewClose: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  preview: { width: '100%', height: 190, borderRadius: 18, backgroundColor: '#111827', marginBottom: 14 },
  fieldLabel: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 6 },
  input: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', color: colors.text, paddingHorizontal: 13, fontSize: 14, fontWeight: '800' },
  choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 7, marginBottom: 12 },
  choice: { borderRadius: 14, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 8 },
  choiceOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  choiceText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  choiceTextOn: { color: '#fff' },
  noCandidate: { color: colors.amber, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 10, paddingTop: 18 },
  retakeButton: { flex: 1, minHeight: 52, borderRadius: 17, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  retakeText: { color: colors.coral, fontSize: 14, fontWeight: '900' },
  confirmButton: { flex: 2, minHeight: 52, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  confirmText: { color: '#fff', fontSize: 14, fontWeight: '900' },
});
