import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { httpsCallable } from './viewAs/guardedFunctions';

import { auth, cloudFunctions } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, roleKey, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';

export default function OwnerPasswordResetScreen({ navigation, route }: any) {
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
              Alert.alert('Reset failed', friendlyError(error?.message || 'Could not reset employee password.'));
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
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 150 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Reset Employee Password</Text>
              <Text style={s.sub}>No employee list is loaded. Enter Employee ID or email only.</Text>
            </View>
          </View>

          {!isOwner && (
            <PremiumCard>
              <Text style={s.cardTitle}>Owner only</Text>
              <Text style={s.helper}>This tool is available only from the Owner account.</Text>
            </PremiumCard>
          )}

          <PremiumCard>
            <Text style={s.cardTitle}>Temporary Password</Text>
            <Text style={s.helper}>This action performs one targeted lookup only. No employee list is displayed.</Text>
            <TextInput
              value={employeeIdOrEmail}
              onChangeText={setEmployeeIdOrEmail}
              placeholder="Employee ID or email"
              placeholderTextColor={colors.mutedText}
              style={s.input}
              autoCorrect={false}
              autoCapitalize="none"
            />
            <TextInput value={password} onChangeText={setPassword} placeholder="Temporary Password" placeholderTextColor={colors.mutedText} style={s.input} secureTextEntry />
            <TextInput value={confirm} onChangeText={setConfirm} placeholder="Confirm Temporary Password" placeholderTextColor={colors.mutedText} style={s.input} secureTextEntry />
            <TouchableOpacity style={[s.button, (!isOwner || saving) && { opacity: 0.55 }]} onPress={resetPassword} disabled={!isOwner || saving} activeOpacity={0.88}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>Reset Password</Text>}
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
  if (message.includes('auth')) return 'Firebase Auth could not update this employee.';
  return message.replace('Firebase Functions: ', '');
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 15 },
});
