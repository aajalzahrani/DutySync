import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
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
import { httpsCallable } from './viewAs/guardedFunctions';

import { auth, cloudFunctions } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

export default function OwnerPasswordResetScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.ownerPassword);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isOwner = roleKey(user?.role) === 'owner';
  const [employeeIdOrEmail, setEmployeeIdOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);

  async function resetPassword() {
    if (!isOwner) {
      Alert.alert('Not allowed', 'Only Owner can reset employee passwords.');
      return;
    }
    const identifier = employeeIdOrEmail.trim();
    const temp = password.trim();
    if (!identifier) {
      Alert.alert('Missing employee', 'Enter Employee ID or email.');
      return;
    }
    if (temp.length < 6) {
      Alert.alert('Weak password', 'Temporary password must be at least 6 characters.');
      return;
    }
    if (temp !== confirm.trim()) {
      Alert.alert('Password mismatch', 'Please confirm the same temporary password.');
      return;
    }

    Alert.alert(
      'Reset Password',
      'Set this temporary password? The employee will be forced to change it after first login.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              setSaving(true);
              const idToken = await auth.currentUser?.getIdToken(true);
              if (!idToken) {
                throw new Error('Authentication is required. Please sign out and sign in again.');
              }
              const fn = httpsCallable(cloudFunctions, 'resetEmployeeTemporaryPassword');
              await fn({ employeeIdOrEmail: identifier, temporaryPassword: temp, idToken });
              setEmployeeIdOrEmail('');
              setPassword('');
              setConfirm('');
              Alert.alert('Password reset', 'Temporary password was set. The employee must change it after login.');
            } catch (error: any) {
              console.log('Reset employee password error:', error);
              Alert.alert('Reset failed', friendlyError(String(error?.code || '')));
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: 150 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <ProfileJourneyHero
            title="Reset Employee Password"
            subtitle="Set a temporary password for an employee."
            eyebrow="OWNER SECURITY"
            kind="security"
            tone="amber"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />

          {!isOwner && (
            <PremiumCard>
              <Text style={s.cardTitle}>Owner only</Text>
              <Text style={s.helper}>This tool is available only from the Owner account.</Text>
            </PremiumCard>
          )}

          <PremiumCard>
            <Text style={s.cardTitle}>Temporary Password</Text>
            <Text style={s.helper}>Enter an employee ID or email, then set a temporary password.</Text>
            <TextInput
              value={employeeIdOrEmail}
              onChangeText={setEmployeeIdOrEmail}
              placeholder="Employee ID or email"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.input}
              autoCorrect={false}
              autoCapitalize="none"
            />
            <TextInput value={password} onChangeText={setPassword} placeholder="Temporary Password" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} secureTextEntry />
            <TextInput value={confirm} onChangeText={setConfirm} placeholder="Confirm Temporary Password" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} style={s.input} secureTextEntry />
            <TouchableOpacity style={[s.button, (!isOwner || saving) && { opacity: 0.55 }]} onPress={resetPassword} disabled={!isOwner || saving} activeOpacity={0.88}>
              {saving ? <ActivityIndicator color={appearance.palette.onCoralAction} /> : <Text style={s.buttonText}>Reset Password</Text>}
            </TouchableOpacity>
          </PremiumCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function friendlyError(message: string) {
  if (message.includes('not-found')) return 'Employee not found. Please check the Employee ID or email.';
  if (message.includes('permission')) return 'Only Owner can reset employee passwords.';
  if (message.includes('auth')) return 'Could not update this employee account.';
  return 'Could not reset employee password. Please try again.';
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingTop: 10 },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
});
