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
import { updatePassword } from 'firebase/auth';
import { doc, serverTimestamp } from 'firebase/firestore';

import { auth, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { hasAcceptedCurrentPolicy } from './policy';
import { useAppSession } from './session/AppSessionContext';
import { updateDoc } from './viewAs/guardedFirestore';

export default function ForceChangePasswordScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.forcePassword);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const { currentUser, setSessionUser } = useAppSession();
  const user = currentUser || route?.params?.user || {};
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);

  function getPostPasswordDestination(nextUser: any) {
    const role = String(nextUser?.role || '').trim().toLowerCase();
    if (Platform.OS === 'web' && ['owner', 'operation'].includes(role)) {
      return { name: 'OperationsPortal', params: { module: 'dashboard' } };
    }
    return { name: 'MainTabs', params: { user: nextUser, screen: 'HomeTab' } };
  }

  async function changePassword() {
    const next = password.trim();
    if (next.length < 6) {
      Alert.alert('Weak password', 'New password must be at least 6 characters.');
      return;
    }
    if (next !== confirm.trim()) {
      Alert.alert('Password mismatch', 'Please confirm the same new password.');
      return;
    }
    if (!auth.currentUser) {
      Alert.alert('Session expired', 'Please sign in again using the temporary password.');
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
      return;
    }

    try {
      setSaving(true);
      await updatePassword(auth.currentUser, next);
      await updateDoc(doc(db, 'employees', user.id || user.employeeId), {
        mustChangePassword: false,
        passwordChangedAt: serverTimestamp(),
      });
      const updatedUser = { ...user, mustChangePassword: false };
      await setSessionUser(updatedUser, 'verified');
      if (!hasAcceptedCurrentPolicy(updatedUser)) {
        navigation.reset({ index: 0, routes: [{ name: 'PolicyScreen', params: { user: updatedUser, requireAccept: true } }] });
        return;
      }
      const destination = getPostPasswordDestination(updatedUser);
      navigation.reset({ index: 0, routes: [{ name: destination.name, params: destination.params }] });
    } catch (error) {
      console.log('Force change password error:', error);
      Alert.alert('Password change failed', 'Please sign in again with the temporary password and try changing it immediately.');
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 80 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <View style={s.iconCircle}><Ionicons name="key-outline" size={24} color={colors.coral} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Change Password</Text>
              <Text style={s.sub}>You must change the temporary password before using DutySync.</Text>
            </View>
          </View>

          <PremiumCard>
            <Text style={s.cardTitle}>Set a New Password</Text>
            <Text style={s.helper}>This is required after password reset.</Text>
            <TextInput value={password} onChangeText={setPassword} placeholder="New Password" placeholderTextColor={colors.mutedText} style={s.input} secureTextEntry />
            <TextInput value={confirm} onChangeText={setConfirm} placeholder="Confirm New Password" placeholderTextColor={colors.mutedText} style={s.input} secureTextEntry />
            <TouchableOpacity style={s.button} onPress={changePassword} disabled={saving} activeOpacity={0.88}>
              {saving ? <ActivityIndicator color={appearance.palette.onCoralAction} /> : <Text style={s.buttonText}>Update Password</Text>}
            </TouchableOpacity>
          </PremiumCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  iconCircle: { width: 52, height: 52, borderRadius: 20, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
});
