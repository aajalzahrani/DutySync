import * as Application from 'expo-application';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import { auth, db } from './firebaseConfig';
import { registerForPushNotifications } from './usePushNotifications';
import { colors, shadow } from './theme';
import { hasAcceptedCurrentPolicy } from './policy';
import { DEMO_USER } from './demoData';
import { canonicalEmployeeId, evaluateEffectiveEmployeeAccess } from './employeeAccess';

const DEFAULT_EMAIL_DOMAIN = 'kfmc.med.sa';

function normalizeLoginEmail(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.includes('@') ? trimmed : `${trimmed}@${DEFAULT_EMAIL_DOMAIN}`;
}

function getPostLoginDestination(user: any) {
  const role = String(user?.role || '').trim().toLowerCase();
  if (Platform.OS === 'web' && ['owner', 'operation'].includes(role)) {
    return { name: 'OperationsPortal', params: { user } };
  }
  return { name: 'MainTabs', params: { user, screen: 'HomeTab' } };
}

async function waitForAuthSessionReady(timeoutMs = 4000) {
  if (auth.currentUser) {
    try {
      await auth.currentUser.getIdToken();
    } catch {}
    return auth.currentUser;
  }

  return await new Promise<any>((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error('Timed out while preparing the web session.'));
    }, timeoutMs);

    const unsubscribe = onAuthStateChanged(
      auth,
      async (firebaseUser) => {
        if (!firebaseUser) return;
        clearTimeout(timeout);
        unsubscribe();
        try {
          await firebaseUser.getIdToken();
        } catch {}
        resolve(firebaseUser);
      },
      (error) => {
        clearTimeout(timeout);
        unsubscribe();
        reject(error);
      }
    );
  });
}

export default function LoginScreen({ navigation }: any) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadEmployeeByEmail(workEmail: string) {
    const snap = await getDocs(query(collection(db, 'employees'), where('email', '==', workEmail.trim().toLowerCase()), limit(1)));
    if (snap.empty) return null;
    const employeeDoc = snap.docs[0];
    return { id: employeeDoc.id, ...employeeDoc.data() } as any;
  }

  async function handleLogin() {
    const workEmail = normalizeLoginEmail(email);
    if (!workEmail || !password.trim()) {
      Alert.alert('Missing information', 'Please enter email and password.');
      return;
    }

    try {
      setLoading(true);
      await signInWithEmailAndPassword(auth, workEmail, password.trim());
      if (Platform.OS === 'web') {
        await waitForAuthSessionReady();
      }
      const user = await loadEmployeeByEmail(workEmail);

      if (!user) {
        Alert.alert('Login failed', 'Your email is not linked to an employee record. Please contact RCA Operation.');
        return;
      }
      let canonicalId = '';
      try {
        canonicalId = canonicalEmployeeId(user.employeeId || user.employeeIdNormalized || user.id);
      } catch {
        try {
          await signOut(auth);
        } catch {}
        Alert.alert('Login failed', 'This employee record has an invalid Employee ID. Please contact RCA Operation.');
        return;
      }
      user.employeeId = canonicalId;
      user.employeeIdNormalized = canonicalId;
      const access = evaluateEffectiveEmployeeAccess(user);
      if (!access.allowed) {
        try {
          await signOut(auth);
        } catch {}
        if (access.reason === 'source_not_started' && access.effectiveAccessStartDate) {
          Alert.alert('Access not started', `Your app access starts on ${access.effectiveAccessStartDate}.`);
        } else {
          Alert.alert('Account inactive', 'Your account is inactive. Please contact your supervisor or administrator.');
        }
        return;
      }

      await registerForPushNotifications(user.employeeId || user.id);
      await AsyncStorage.setItem('currentUser', JSON.stringify(user));

      if (user.mustChangePassword === true) {
        navigation.reset({ index: 0, routes: [{ name: 'ForceChangePassword', params: { user } }] });
        return;
      }

      if (!hasAcceptedCurrentPolicy(user)) {
        navigation.reset({ index: 0, routes: [{ name: 'PolicyScreen', params: { user, requireAccept: true } }] });
        return;
      }

      const next = getPostLoginDestination(user);
      navigation.reset({ index: 0, routes: [next] });
    } catch (error: any) {
      console.log('Login error:', error);
      Alert.alert('Login failed', getLoginError(error));
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    await AsyncStorage.setItem('currentUser', JSON.stringify(DEMO_USER));
    navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { user: DEMO_USER, screen: 'HomeTab' } }] });
  }

  const loginAppVersionText = `${Application.nativeApplicationVersion || '1.0.0'} (${Application.nativeBuildVersion || '1'})`;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.logoWrap}>
            <LinearGradient colors={[colors.navy, colors.navySoft]} style={styles.logo}>
              <Text style={styles.logoText}>DS</Text>
            </LinearGradient>
            <Text style={styles.appName}>DutySync</Text>
            <Text style={styles.tagline}>Schedule, requests, and bookings.</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign In</Text>
            <Text style={styles.cardSub}>Use the username or work email</Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="Username or Work Email" placeholderTextColor={colors.mutedText} style={styles.input} autoCapitalize="none" keyboardType="email-address" returnKeyType="next" />
            <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={colors.mutedText} style={styles.input} secureTextEntry returnKeyType="done" onSubmitEditing={handleLogin} />
            <TouchableOpacity style={styles.button} onPress={handleLogin} disabled={loading} activeOpacity={0.88}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign In</Text>}
            </TouchableOpacity>

            <View style={styles.helpColumn}>
              <TouchableOpacity style={styles.demoBtn} onPress={handleDemo}>
                <Ionicons name="sparkles-outline" size={17} color={colors.navy} />
                <Text style={styles.demoText}>Explore Demo</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('RequestAccess')}>
                <Ionicons name="person-add-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>Request Access</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ResetPassword', { email })}>
                <Ionicons name="help-circle-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>Forgot password?</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ActivateAccount')}>
                <Ionicons name="person-add-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>First time login?</Text>
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.footer}>v{loginAppVersionText}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function getLoginError(error: any) {
  const code = String(error?.code || error?.message || '');
  if (code.includes('invalid-credential') || code.includes('wrong-password')) return 'Invalid email or password.';
  if (code.includes('user-not-found')) return 'No account was found for this email. Use First time login if your email was imported.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Please try again later.';
  return 'Could not sign in. Please check your details.';
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 28, paddingBottom: 32, justifyContent: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 24 },
  logo: { width: 92, height: 92, borderRadius: 32, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  logoText: { color: '#fff', fontSize: 30, fontWeight: '900' },
  appName: { color: colors.text, fontSize: 36, fontWeight: '900', letterSpacing: -1, marginTop: 14 },
  tagline: { color: colors.mutedText, fontSize: 14, fontWeight: '700', textAlign: 'center', lineHeight: 20, marginTop: 6, maxWidth: 310 },
  card: { backgroundColor: 'rgba(255,255,255,0.96)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 28, padding: 20, ...shadow.soft },
  cardTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 5, marginBottom: 16 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: '#FFFFFF', fontWeight: '900', fontSize: 15 },
  helpColumn: { gap: 10, marginTop: 14 },
  demoBtn: { minHeight: 44, borderRadius: 16, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  demoText: { color: colors.navy, fontWeight: '900', fontSize: 13, textAlign: 'center' },
  helpBtn: { minHeight: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  helpText: { color: colors.coral, fontWeight: '900', fontSize: 13, textAlign: 'center' },
  infoCard: { marginTop: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 22, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center', ...shadow.soft },
  infoTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  infoSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 3, lineHeight: 17 },
  footer: { textAlign: 'center', color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 20 },
});
