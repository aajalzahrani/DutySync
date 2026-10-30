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
import { sendPasswordResetEmail } from 'firebase/auth';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { auth } from './firebaseConfig';
import { LOGIN_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';

const DEFAULT_EMAIL_DOMAIN = 'kfmc.med.sa';

function normalizeLoginEmail(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.includes('@') ? trimmed : `${trimmed}@${DEFAULT_EMAIL_DOMAIN}`;
}

export default function ResetPasswordScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.resetPassword);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const initialValue = useMemo(() => String(route?.params?.email || ''), [route?.params?.email]);
  const [email, setEmail] = useState(initialValue);
  const [sending, setSending] = useState(false);

  async function handleReset() {
    const workEmail = normalizeLoginEmail(email);
    if (!workEmail) {
      Alert.alert('Missing email', 'Enter your username or work email first.');
      return;
    }

    try {
      setSending(true);
      await sendPasswordResetEmail(auth, workEmail);
      Alert.alert(
        'Reset email sent',
        `We sent a password reset link to ${workEmail}. Please check your inbox and spam folder.`
      );
    } catch (error: any) {
      console.log('sendPasswordResetEmail error:', error);
      Alert.alert('Reset failed', getFriendlyResetError(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={ui.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.header}>
            <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, LOGIN_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={appearance.color(colors.text, 'text')} />
            </TouchableOpacity>
            <View>
              <Text style={s.title}>Reset Password</Text>
              <Text style={s.sub}>Account recovery</Text>
            </View>
          </View>

          <PremiumCard>
            <Text style={s.cardTitle}>Email reset link</Text>
            <Text style={s.text}>
              Enter your username or work email. DutySync will send the official Firebase password reset link to your inbox.
            </Text>

            <SemanticTextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Username or Work Email"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              semanticType="text"
              returnKeyType="done"
              onSubmitEditing={handleReset}
            />

            <TouchableOpacity style={[s.button, sending && { opacity: 0.7 }]} onPress={handleReset} disabled={sending} activeOpacity={0.88}>
              {sending ? <ActivityIndicator color={appearance.palette.onCoralAction} /> : <Text style={s.buttonText}>Send Reset Email</Text>}
            </TouchableOpacity>

            <Text style={s.note}>
              If your username is `ahmed`, DutySync will send the reset email to `ahmed@{DEFAULT_EMAIL_DOMAIN}`.
            </Text>
          </PremiumCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function getFriendlyResetError(error: any) {
  const code = String(error?.code || error?.message || '');
  if (code.includes('user-not-found') || code.includes('invalid-email')) return 'We could not find this work email. Check the username or email and try again.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Please wait a little and try again.';
  if (code.includes('network-request-failed')) return 'Network issue. Please check your connection and try again.';
  return 'Could not send the reset email right now.';
}

const baseReviewedStyles = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  text: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 21, marginTop: 8, marginBottom: 14 },
  input: {
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    borderRadius: 18,
    paddingHorizontal: 15,
    height: 54,
    color: colors.text,
    fontWeight: '800',
    fontSize: 15,
  },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 14, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
  note: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 18, marginTop: 12 },
});
