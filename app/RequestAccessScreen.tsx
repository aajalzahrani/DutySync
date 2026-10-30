import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import SemanticTextInput from './components/SemanticTextInput';
import AdaptiveGrid from './components/AdaptiveGrid';
import { httpsCallable } from './viewAs/guardedFunctions';

import { cloudFunctions } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { LOGIN_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';

type RequestedRole = 'employee' | 'supervisor' | 'line_manager' | 'operation';

const ROLE_OPTIONS: { value: RequestedRole; label: string; subtitle: string }[] = [
  { value: 'employee', label: 'Employee', subtitle: 'Regular staff access' },
  { value: 'supervisor', label: 'Supervisor', subtitle: 'View and track team activity' },
  { value: 'line_manager', label: 'Line Manager', subtitle: 'View staff and approvals' },
  { value: 'operation', label: 'Operation', subtitle: 'Management and approval access' },
];

export default function RequestAccessScreen({ navigation }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestAccess);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const [fullName, setFullName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [requestedRole, setRequestedRole] = useState<RequestedRole>('employee');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);

  const selectedRole = useMemo(() => ROLE_OPTIONS.find((item) => item.value === requestedRole) || ROLE_OPTIONS[0], [requestedRole]);

  async function submitRequest() {
    const payload = {
      fullName: fullName.trim(),
      employeeId: employeeId.trim(),
      email: email.trim().toLowerCase(),
      requestedRole,
      reason: reason.trim(),
    };

    if (!payload.fullName || !payload.email) {
      Alert.alert('Missing information', 'Please enter your name and email.');
      return;
    }

    try {
      setLoading(true);
      const fn = httpsCallable(cloudFunctions, 'submitAccessRequest');
      await fn(payload);
      Alert.alert(
        'Request sent',
        'Your access request was submitted. The Owner will review it and decide whether to approve or reject it.',
        [{ text: 'OK', onPress: () => goBackOrFallback(navigation, LOGIN_FALLBACK) }]
      );
    } catch (error: any) {
      console.log('Submit access request error:', error);
      Alert.alert('Request failed', 'Could not submit your request. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 40 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, LOGIN_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={appearance.color(colors.text, 'text')} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Request Access</Text>
              <Text style={s.sub}>Ask the Owner for access to DutySync.</Text>
            </View>
          </View>

          <PremiumCard>
            <Text style={s.cardTitle}>Access request</Text>
            <Text style={s.helper}>
              If your employee record already exists, the Owner can approve this request and you can continue with activation.
            </Text>

            <SemanticTextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Full name"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.input}
              autoCapitalize="words"
            />
            <SemanticTextInput
              value={employeeId}
              onChangeText={setEmployeeId}
              placeholder="Employee ID (optional)"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.input}
              keyboardType="number-pad"
            />
            <SemanticTextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Work email"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.input}
              autoCapitalize="none"
              keyboardType="email-address"
              semanticType="email"
            />

            <Text style={s.sectionLabel}>Requested role</Text>
            <AdaptiveGrid minItemWidth={126} maxColumns={2} gap={10} style={s.roleGrid}>
              {ROLE_OPTIONS.map((item) => {
                const active = requestedRole === item.value;
                return (
                  <TouchableOpacity
                    key={item.value}
                    style={[s.roleChip, active && s.roleChipOn]}
                    onPress={() => setRequestedRole(item.value)}
                    activeOpacity={0.88}
                  >
                    <Text style={[s.roleChipText, active && s.roleChipTextOn]}>{item.label}</Text>
                    <Text style={[s.roleChipSub, active && s.roleChipSubOn]}>{item.subtitle}</Text>
                  </TouchableOpacity>
                );
              })}
            </AdaptiveGrid>

            <SemanticTextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Reason / notes (optional)"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={[s.input, s.textArea]}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />

            <View style={s.previewCard}>
              <Text style={s.previewLabel}>Selected role</Text>
              <Text style={s.previewValue}>{selectedRole.label}</Text>
            </View>

            <TouchableOpacity style={[s.button, loading && { opacity: 0.7 }]} onPress={submitRequest} disabled={loading} activeOpacity={0.88}>
              {loading ? <ActivityIndicator color={appearance.palette.onCoralAction} /> : <Text style={s.buttonText}>Send Request</Text>}
            </TouchableOpacity>
          </PremiumCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  textArea: { minHeight: 110, paddingTop: 14, height: 110 },
  sectionLabel: { color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 10, marginTop: 4 },
  roleGrid: { marginBottom: 8 },
  roleChip: { width: '100%', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 14, minHeight: 86, justifyContent: 'center' },
  roleChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  roleChipText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  roleChipTextOn: { color: '#fff' },
  roleChipSub: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 4, lineHeight: 16 },
  roleChipSubOn: { color: 'rgba(255,255,255,0.78)' },
  previewCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 14, marginBottom: 12 },
  previewLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  previewValue: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 4 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
});
