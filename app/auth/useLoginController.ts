import { useState } from 'react';
import { Alert, Platform } from 'react-native';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword } from 'firebase/auth';

import { auth, db } from '../firebaseConfig';
import { hasAcceptedCurrentPolicy } from '../policy';
import { DEMO_USER } from '../demoData';
import { canonicalEmployeeId, evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { useAppSession } from '../session/AppSessionContext';
import {
  deviceAccountBindingMessage,
  ensureCurrentDeviceAccountBinding,
  isDeviceAccountBindingConflict,
  isDeviceIdentityUnavailable,
} from '../security/deviceAccountBinding';
import { getPostLoginDestination, normalizeLoginEmail } from './loginRouting';

async function waitForAuthSessionReady(timeoutMs = 4000) {
  if (auth.currentUser) {
    try { await auth.currentUser.getIdToken(); } catch {}
    return auth.currentUser;
  }

  return new Promise<any>((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error('Timed out while preparing the web session.'));
    }, timeoutMs);
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) return;
      clearTimeout(timeout);
      unsubscribe();
      try { await firebaseUser.getIdToken(); } catch {}
      resolve(firebaseUser);
    }, (error) => {
      clearTimeout(timeout);
      unsubscribe();
      reject(error);
    });
  });
}

async function loadAuthenticatedEmployee(authUid: string) {
  const uid = String(authUid || '').trim();
  if (!uid) return null;
  const employeeQuery = query(collection(db, 'employees'), where('authUid', '==', uid), limit(2));
  const snap = await getDocs(employeeQuery);
  if (snap.size !== 1) return null;
  const employeeDoc = snap.docs[0];
  return { id: employeeDoc.id, ...employeeDoc.data() } as any;
}

export function useLoginController(navigation: any) {
  const { setSessionUser, signOutSafely } = useAppSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);

  async function handleLogin() {
    const workEmail = normalizeLoginEmail(email);
    if (!workEmail || !password.trim()) {
      Alert.alert('Missing information', 'Please enter email and password.');
      return;
    }

    try {
      setLoading(true);
      const credential = await signInWithEmailAndPassword(auth, workEmail, password.trim());
      const firebaseUser = Platform.OS === 'web' ? await waitForAuthSessionReady() : credential.user;
      const authUid = String(firebaseUser?.uid || auth.currentUser?.uid || '').trim();
      const user = await loadAuthenticatedEmployee(authUid);

      if (!user) {
        await signOutSafely();
        Alert.alert('Login failed', 'Your email is not linked to an employee record. Please contact RCA Operation.');
        return;
      }

      let canonicalId = '';
      try {
        canonicalId = canonicalEmployeeId(user.employeeId || user.employeeIdNormalized || user.id);
      } catch {
        await signOutSafely();
        Alert.alert('Login failed', 'This employee record has an invalid Employee ID. Please contact RCA Operation.');
        return;
      }
      user.employeeId = canonicalId;
      user.employeeIdNormalized = canonicalId;

      const access = evaluateEffectiveEmployeeAccess(user);
      if (!access.allowed) {
        await signOutSafely();
        if (access.reason === 'source_not_started' && access.effectiveAccessStartDate) {
          Alert.alert('Access not started', `Your app access starts on ${access.effectiveAccessStartDate}.`);
        } else {
          Alert.alert('Account inactive', 'Your account is inactive. Please contact your supervisor or administrator.');
        }
        return;
      }

      try {
        await ensureCurrentDeviceAccountBinding({ force: true });
      } catch (error) {
        await signOutSafely({ force: true });
        throw error;
      }

      await setSessionUser(user, 'verified');
      if (user.mustChangePassword === true) {
        navigation.reset({ index: 0, routes: [{ name: 'ForceChangePassword', params: { user } }] });
        return;
      }
      if (!hasAcceptedCurrentPolicy(user)) {
        navigation.reset({ index: 0, routes: [{ name: 'PolicyScreen', params: { user, requireAccept: true } }] });
        return;
      }
      navigation.reset({ index: 0, routes: [getPostLoginDestination(user, Platform.OS)] });
    } catch (error: any) {
      console.log('Login error:', error);
      Alert.alert('Login failed', getLoginError(error));
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    await setSessionUser(DEMO_USER, 'verified');
    navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { user: DEMO_USER, screen: 'HomeTab' } }] });
  }

  return { email, setEmail, password, setPassword, loading, passwordVisible, setPasswordVisible, handleLogin, handleDemo };
}

function getLoginError(error: any) {
  if (isDeviceAccountBindingConflict(error) || isDeviceIdentityUnavailable(error)) return deviceAccountBindingMessage(error);
  const code = String(error?.code || error?.message || '');
  if (code.includes('invalid-credential') || code.includes('wrong-password')) return 'Invalid email or password.';
  if (code.includes('user-not-found')) return 'No account was found for this email. Use First time login if your email was imported.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Please try again later.';
  return 'Could not sign in. Please check your details.';
}
