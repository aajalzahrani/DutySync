import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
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
import { httpsCallable } from './viewAs/guardedFunctions';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { signInWithEmailAndPassword } from 'firebase/auth';

import { auth, cloudFunctions, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { canonicalEmployeeId, INVALID_EMPLOYEE_ID_MESSAGE } from './employeeAccess';
import { useAppSession } from './session/AppSessionContext';
import { deviceAccountBindingMessage, ensureCurrentDeviceAccountBinding } from './security/deviceAccountBinding';
import { LOGIN_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';

export default function ActivateAccountScreen({ navigation }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.activateAccount);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const { setSessionUser, signOutSafely } = useAppSession();
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadEmployeeByEmail(workEmail: string) {
    const authUid = auth.currentUser?.uid;
    if (!authUid) return null;
    const snap = await getDocs(query(collection(db, 'employees'), where('authUid', '==', authUid), limit(2)));
    if (snap.size !== 1) return null;
    const d = snap.docs[0];
    const employee = { id: d.id, ...d.data() } as any;
    return String(employee.email || '').trim().toLowerCase() === workEmail.trim().toLowerCase() ? employee : null;
  }

  async function activateAccount() {
    const employeeIdRaw = employeeId.trim();
    let id = '';
    try {
      id = canonicalEmployeeId(employeeIdRaw);
    } catch {
      Alert.alert('Invalid Employee ID', INVALID_EMPLOYEE_ID_MESSAGE);
      return;
    }
    const workEmail = email.trim().toLowerCase();
    const newPassword = password.trim();

    if (!id || !workEmail || !newPassword || !confirm.trim()) {
      Alert.alert('Missing information', 'Please enter employee ID, email, and password.');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Weak password', 'Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirm.trim()) {
      Alert.alert('Password mismatch', 'Please confirm the same password.');
      return;
    }

    try {
      setLoading(true);
      const activate = httpsCallable(cloudFunctions, 'activateEmployeeAccount');
      await activate({ employeeId: id, employeeIdRaw, email: workEmail, password: newPassword });

      await signInWithEmailAndPassword(auth, workEmail, newPassword);
      const employee = await loadEmployeeByEmail(workEmail);
      if (!employee) throw new Error('Employee profile was not found after activation.');

      const canonicalId = canonicalEmployeeId(employee.employeeIdNormalized || employee.employeeId || employee.id);
      const sessionEmployee = { ...employee, employeeId: canonicalId, employeeIdNormalized: canonicalId };
      try {
        await ensureCurrentDeviceAccountBinding({ force: true });
      } catch (error) {
        await signOutSafely({ force: true });
        throw error;
      }
      await setSessionUser(sessionEmployee, 'verified');
      navigation.reset({ index: 0, routes: [{ name: 'PolicyScreen', params: { user: sessionEmployee, requireAccept: true } }] });
    } catch (error: any) {
      console.log('Activate account error:', error);
      const message = error?.message || 'Could not activate the account.';
      if (String(error?.code || '').includes('device-account') || String(error?.details?.reason || '') === 'device-account-conflict') {
        Alert.alert('Device already registered', deviceAccountBindingMessage(error));
      } else {
        Alert.alert('Activation failed', friendlyError(message));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 80 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, LOGIN_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={appearance.color(colors.text, 'text')} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Activate Account</Text>
            </View>
          </View>

          <PremiumCard>
            <Text style={s.cardTitle}>First Time Login</Text>
            <Text style={s.helper}>If your employee ID and email match the imported list, you can create your own password here.</Text>
            <SemanticTextInput value={employeeId} onChangeText={setEmployeeId} placeholder="Employee ID" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} autoCapitalize="none" keyboardType="default" />
            <SemanticTextInput value={email} onChangeText={setEmail} placeholder="Work Email" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} autoCapitalize="none" keyboardType="email-address" semanticType="email" />
            <SemanticTextInput value={password} onChangeText={setPassword} placeholder="New Password" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} secureTextEntry />
            <SemanticTextInput value={confirm} onChangeText={setConfirm} placeholder="Confirm New Password" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} secureTextEntry />
            <TouchableOpacity style={s.button} onPress={activateAccount} disabled={loading} activeOpacity={0.88}>
              {loading ? <ActivityIndicator color={appearance.palette.onCoralAction} /> : <Text style={s.buttonText}>Activate Account</Text>}
            </TouchableOpacity>
          </PremiumCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function friendlyError(message: string) {
  if (message.includes('already')) return 'This account is already activated. Please sign in or contact RCA Operation.';
  const startMatch = message.match(/access starts on (\d{4}-\d{2}-\d{2})/i);
  if (startMatch) return `Your app access starts on ${startMatch[1]}.`;
  if (message.includes('inactive') || message.includes('access period')) return 'This employee record is inactive or outside its current access period. Please contact RCA Operation.';
  if (message.includes('not-found')) return 'Employee ID and email do not match our records. Please contact RCA Operation.';
  if (message.includes('match')) return 'Employee ID and email do not match our records. Please contact RCA Operation.';
  return message.replace('Firebase Functions: ', '');
}

const baseReviewedStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
});
