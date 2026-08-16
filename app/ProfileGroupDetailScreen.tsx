import * as Application from 'expo-application';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { httpsCallable } from './viewAs/guardedFunctions';

import { EmptyBox, FieldRow, PremiumCard, canUseDashboard, roleKey, ui } from './DutySyncUI';
import { auth, cloudFunctions, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import RosterImport from './components/RosterImport';
import {
  PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
  PERSONNEL_BLOCKING_CERTIFICATE_LABELS,
  canViewStaffPersonnelFiles,
} from './personnelFileService';
import { isDemoUser } from './demoData';
import { useAppSession } from './session/AppSessionContext';
import { useBiometricLock } from './security/BiometricLockContext';
import { useNotificationCenter } from './notifications/NotificationProvider';
import NotificationHealthPanel from './notifications/NotificationHealthPanel';
import {
  isAccountDeletionAuthenticationError,
  requestPermanentAccountDeletion,
} from './accountDeletionService';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { setDoc } from './viewAs/guardedFirestore';

type GroupKey =
  | 'myProfile'
  | 'security'
  | 'notifications'
  | 'notificationHealth'
  | 'communicationDirectory'
  | 'myTools'
  | 'management'
  | 'operation'
  | 'owner'
  | 'policies'
  | 'about'
  | 'broadcastNotification'
  | 'personnelFileControls';

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

type BroadcastPreview = {
  eligibleCount: number;
  excludedCount: number;
  excludedReasons: Record<string, number>;
};

const broadcastPreviewCache = new Map<string, BroadcastPreview>();
const broadcastPreviewInFlight = new Map<string, Promise<BroadcastPreview>>();

function createBroadcastId() {
  return `broadcast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function normalizeRole(role: any) {
  return roleKey(role);
}

function GroupActionRow({ icon, title, subtitle, onPress, tone = colors.coral }: any) {
  return (
    <TouchableOpacity style={s.actionRow} onPress={onPress} activeOpacity={0.88} delayPressIn={0} hitSlop={TAP_HIT_SLOP}>
      <View style={s.actionIconWrap}>
        <Ionicons name={icon} size={21} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.actionTitle}>{title}</Text>
        {!!subtitle && <Text style={s.actionSubtitle}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
    </TouchableOpacity>
  );
}

function SettingRow({ label, value, onValueChange, disabled }: any) {
  return (
    <View style={s.settingRow}>
      <Text style={s.settingLabel}>{label}</Text>
      <Switch value={!!value} onValueChange={onValueChange} disabled={disabled} trackColor={{ false: colors.border, true: colors.sage }} thumbColor="#fff" />
    </View>
  );
}

export default function ProfileGroupDetailScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const { currentDeviceState, setDeviceEnabled } = useNotificationCenter();
  const biometric = useBiometricLock();
  const groupKey = (route?.params?.groupKey || 'myProfile') as GroupKey;
  const insets = useSafeAreaInsets();
  const demo = isDemoUser(user);

  useEffect(() => {
    if (groupKey === 'security' && !demo && !session.isViewAsActive) {
      void biometric.refreshAvailability();
    }
  }, [biometric.refreshAvailability, demo, groupKey, session.isViewAsActive]);
  const normalizedRole = normalizeRole(user?.role);
  const verifiedForManagement = demo || session.verificationStatus === 'verified';
  const ownerOnly = verifiedForManagement && normalizedRole === 'owner';
  const ownerOrOperation = verifiedForManagement && ['owner', 'operation'].includes(normalizedRole);
  const canViewManagement = ownerOrOperation
    || canViewStaffPersonnelFiles(user?.role);
  const canViewStaffAndOrienteeDirectories = ['owner', 'operation', 'line_manager', 'supervisor', 'admin', 'management'].includes(normalizedRole);
  const [savingNotificationsSetting, setSavingNotificationsSetting] = useState(false);
  const [accountDeletionState, setAccountDeletionState] = useState<'idle' | 'deleting'>('idle');
  const accountDeletionInFlightRef = useRef<Promise<void> | null>(null);
  const [rosterModal, setRosterModal] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastTargetScope, setBroadcastTargetScope] = useState<'all' | 'supervisor' | 'line_manager' | 'operation'>('all');
  const [broadcastId, setBroadcastId] = useState(createBroadcastId);
  const broadcastPreviewAccountKey = String(user?.authUid || auth.currentUser?.uid || user?.employeeDocumentId || user?.employeeId || 'anonymous');
  const initialBroadcastPreviewKey = `${broadcastPreviewAccountKey}:all`;
  const [broadcastPreview, setBroadcastPreview] = useState<BroadcastPreview | null>(broadcastPreviewCache.get(initialBroadcastPreviewKey) || null);
  const [broadcastPreviewVerified, setBroadcastPreviewVerified] = useState(false);
  const [loadingBroadcastPreview, setLoadingBroadcastPreview] = useState(false);
  const [broadcastPreviewError, setBroadcastPreviewError] = useState('');
  const [loadingPersonnelFileControls, setLoadingPersonnelFileControls] = useState(false);
  const [savingPersonnelFileControls, setSavingPersonnelFileControls] = useState(false);
  const [personnelFileControls, setPersonnelFileControls] = useState({
    blockSwap: true,
    blockDaysOff: true,
    blockBooking: false,
    blockingCertificateKeys: { ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS },
  });

  useEffect(() => {
    let mounted = true;

    async function loadPersonnelFileControls() {
      if (groupKey !== 'personnelFileControls' || !ownerOnly || demo) return;
      try {
        setLoadingPersonnelFileControls(true);
        const snap = await getDoc(doc(db, 'settings', 'personnelFile'));
        const data: any = snap.exists() ? snap.data() : {};
        if (!mounted) return;
        setPersonnelFileControls({
          blockSwap: data?.enforcement?.blockSwap !== false,
          blockDaysOff: data?.enforcement?.blockDaysOff !== false,
          blockBooking: data?.enforcement?.blockBooking === true,
          blockingCertificateKeys: {
            ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
            ...(data?.blockingCertificateKeys || {}),
          },
        });
      } catch (error) {
        console.log('Personnel file controls load error:', error);
      } finally {
        if (mounted) setLoadingPersonnelFileControls(false);
      }
    }

    void loadPersonnelFileControls();

    return () => {
      mounted = false;
    };
  }, [demo, groupKey, ownerOnly]);

  useEffect(() => {
    if (groupKey !== 'broadcastNotification' || !ownerOnly || demo) return;
    let active = true;
    async function loadPreview() {
      const previewKey = `${broadcastPreviewAccountKey}:${broadcastTargetScope}`;
      const cachedPreview = broadcastPreviewCache.get(previewKey) || null;
      if (cachedPreview) setBroadcastPreview(cachedPreview);
      setBroadcastPreviewVerified(false);
      setLoadingBroadcastPreview(!cachedPreview);
      setBroadcastPreviewError('');
      const performance = startPerformancePhase('broadcast-notification', 'recipient-preview');
      try {
        let request = broadcastPreviewInFlight.get(previewKey);
        if (!request) {
          request = (async () => {
            const currentAuthUser = auth.currentUser;
            if (!currentAuthUser) {
              const authError: any = new Error('Authentication is required.');
              authError.code = 'unauthenticated';
              throw authError;
            }
            const idToken = await currentAuthUser.getIdToken();
            const callable = httpsCallable(cloudFunctions, 'previewBroadcastRecipients');
            const response: any = await callable({ targetScope: broadcastTargetScope, idToken });
            return response?.data as BroadcastPreview;
          })();
          broadcastPreviewInFlight.set(previewKey, request);
          void request.finally(() => {
            if (broadcastPreviewInFlight.get(previewKey) === request) {
              broadcastPreviewInFlight.delete(previewKey);
            }
          }).catch(() => null);
        }
        const nextPreview = await request;
        if (!nextPreview || typeof nextPreview.eligibleCount !== 'number') {
          const responseError: any = new Error('Recipient preview response is invalid.');
          responseError.code = 'invalid-response';
          throw responseError;
        }
        broadcastPreviewCache.set(previewKey, nextPreview);
        performance.success({ eligible: nextPreview.eligibleCount, excluded: nextPreview.excludedCount });
        if (active) {
          setBroadcastPreview(nextPreview);
          setBroadcastPreviewVerified(true);
        }
      } catch (error) {
        performance.failure(error);
        console.log('Broadcast preview error:', error);
        if (active) {
          if (!cachedPreview) setBroadcastPreview(null);
          setBroadcastPreviewError(dataLoadErrorMessage(
            error,
            'Recipient preview is unavailable. Sending is disabled until it can be verified.',
          ));
        }
      } finally {
        if (active) setLoadingBroadcastPreview(false);
      }
    }
    void loadPreview();
    return () => { active = false; };
  }, [broadcastPreviewAccountKey, broadcastTargetScope, demo, groupKey, ownerOnly]);

  const groupMeta = useMemo(() => {
    const map: Record<GroupKey, { title: string; subtitle: string }> = {
      myProfile: { title: 'My Profile', subtitle: 'Employee details and app information.' },
      security: { title: 'Security', subtitle: 'App unlock and device security.' },
      notifications: { title: 'Notifications', subtitle: 'Turn push notifications on or off for this device.' },
      notificationHealth: { title: 'Notification Health', subtitle: 'Monitor denied permissions and current on-duty delivery risk.' },
      communicationDirectory: { title: 'Communication Directory', subtitle: 'Reach the right RCA contact quickly.' },
      myTools: { title: 'My Tools', subtitle: 'Personal tools and quick references.' },
      management: { title: 'Management Tools', subtitle: 'Management tools for schedule review and Personnel Files.' },
      operation: { title: 'Operation', subtitle: 'Operational controls, portal, schedule upload, and settings.' },
      owner: { title: 'Owner', subtitle: 'Owner-only actions and protection controls.' },
      policies: { title: 'Policies', subtitle: 'Privacy Policy and User Policy.' },
      about: { title: 'About', subtitle: 'App details and support contact.' },
      broadcastNotification: { title: 'Broadcast Notification', subtitle: 'Send one title and body to the selected employee group.' },
      personnelFileControls: { title: 'Personnel File Controls', subtitle: 'Control blocking rules for Swap and Days Off.' },
    };
    return map[groupKey] || map.myProfile;
  }, [groupKey]);

  async function updateNotificationsEnabled(nextEnabled: boolean) {
    try {
      setSavingNotificationsSetting(true);
      if (!demo) await setDeviceEnabled(!!nextEnabled);
    } catch (error) {
      console.log('Notification setting save error:', error);
      Alert.alert('Could not update notifications', 'Please check your connection and try again.');
    } finally {
      setSavingNotificationsSetting(false);
    }
  }

  async function updateBiometricUnlock(nextEnabled: boolean) {
    const result = await biometric.setEnabled(nextEnabled);
    if (result.ok === false) Alert.alert('Secure app unlock', result.message);
  }

  async function testBiometricUnlock() {
    const result = await biometric.testUnlock();
    if (result.ok === false) {
      Alert.alert('Secure app unlock', result.message);
      return;
    }
    Alert.alert('Verified', 'Secure device authentication is working for DutySync on this device.');
  }

  function confirmPermanentAccountDeletion() {
    if (accountDeletionState === 'deleting' || accountDeletionInFlightRef.current) return;
    Alert.alert(
      'Permanently Delete Account?',
      'You will be signed out and will no longer be able to use this account. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Account', style: 'destructive', onPress: () => { void submitAccountDeletion(); } },
      ],
      { cancelable: true },
    );
  }

  function beginAccountDeletion() {
    if (session.isViewAsActive) {
      Alert.alert('View As is read-only', 'Exit View As before changing your real DutySync account.');
      return;
    }
    if (accountDeletionState === 'deleting' || accountDeletionInFlightRef.current) return;
    if (demo) {
      Alert.alert('Demo account', 'Account deletion is unavailable in demo mode.');
      return;
    }
    Alert.alert(
      'Delete Account?',
      'This permanently deletes your DutySync account and account-related data. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: confirmPermanentAccountDeletion },
      ],
      { cancelable: true },
    );
  }

  async function submitAccountDeletion() {
    if (accountDeletionInFlightRef.current) return accountDeletionInFlightRef.current;
    const deletionPromise = (async () => {
      setAccountDeletionState('deleting');
      let completed = false;
      try {
        await requestPermanentAccountDeletion();
        await session.completeAccountDeletionLocally();
        completed = true;
        navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
        Alert.alert('Account Deleted', 'Your DutySync account has been permanently deleted.');
      } catch (error) {
        if (isAccountDeletionAuthenticationError(error)) {
          await session.signOutSafely();
          completed = true;
          navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
          Alert.alert('Session expired', 'Please sign in again to manage your account.');
          return;
        }
        console.log('Account deletion error:', String((error as any)?.code || 'request_failed'));
        Alert.alert('Unable to delete account', 'Unable to delete the account right now. Please try again.');
      } finally {
        accountDeletionInFlightRef.current = null;
        if (!completed) setAccountDeletionState('idle');
      }
    })();
    accountDeletionInFlightRef.current = deletionPromise;
    return deletionPromise;
  }

  async function savePersonnelFileControls(nextPatch: Partial<typeof personnelFileControls>) {
    const previous = personnelFileControls;
    const next = {
      ...personnelFileControls,
      ...nextPatch,
      blockingCertificateKeys: {
        ...personnelFileControls.blockingCertificateKeys,
        ...(nextPatch.blockingCertificateKeys || {}),
      },
    };
    setPersonnelFileControls(next);

    try {
      setSavingPersonnelFileControls(true);
      const enforcementEnabled = !!(next.blockSwap || next.blockDaysOff);
      await setDoc(doc(db, 'settings', 'personnelFile'), {
        enabled: true,
        employeeHomeCardEnabled: true,
        enforcement: {
          enabled: enforcementEnabled,
          blockSwap: !!next.blockSwap,
          blockDaysOff: !!next.blockDaysOff,
          blockBooking: !!next.blockBooking,
        },
        blockingCertificateKeys: next.blockingCertificateKeys,
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || 'owner-profile',
      }, { merge: true });
    } catch (error) {
      console.log('Personnel file controls save error:', error);
      setPersonnelFileControls(previous);
      Alert.alert('Could not save Personnel File controls', 'Please check your connection and try again.');
    } finally {
      setSavingPersonnelFileControls(false);
    }
  }

  async function sendBroadcast() {
    if (!ownerOnly || broadcasting) return;
    const title = broadcastTitle.trim();
    const body = broadcastBody.trim();
    if (!title || !body) {
      Alert.alert('Missing details', 'Please enter both title and message.');
      return;
    }

    try {
      setBroadcasting(true);
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) {
        throw new Error('Please sign in again before sending a broadcast.');
      }
      const idToken = await currentAuthUser.getIdToken(true);
      const callable = httpsCallable(cloudFunctions, 'sendBroadcastNotification');
      await callable({ title, body, idToken, targetScope: broadcastTargetScope, broadcastId });
      setBroadcastTitle('');
      setBroadcastBody('');
      setBroadcastId(createBroadcastId());
      Alert.alert('Sent', 'Broadcast notification sent successfully.');
      navigation.goBack();
    } catch (error) {
      console.log('Broadcast send error:', error);
      Alert.alert('Send failed', 'Authentication is required. Please sign out and sign in again.');
    } finally {
      setBroadcasting(false);
    }
  }

  function renderRowList(items: Array<{ key: string; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }>) {
    return (
      <PremiumCard>
        {items.map((item, index) => (
          <View key={item.key}>
            <GroupActionRow {...item} />
            {index < items.length - 1 && <View style={s.divider} />}
          </View>
        ))}
      </PremiumCard>
    );
  }

  function renderGroupContent() {
    switch (groupKey) {
      case 'myProfile':
        return (
          <>
            <PremiumCard>
              <FieldRow label="Employee ID" value={user?.employeeId || 'Not available'} />
              <FieldRow label="Line Manager" value={user?.lineManagerName || user?.lineManagerEmployeeId || 'Not available'} />
              <FieldRow label="App Version" value={`${Application.nativeApplicationVersion || 'App'} (${Application.nativeBuildVersion || 'Build'})`} />
            </PremiumCard>
            <Text style={s.accountSectionTitle}>Account</Text>
            <PremiumCard>
              <TouchableOpacity
                testID="my-profile-delete-account"
                style={[s.deleteAccountRow, accountDeletionState === 'deleting' && s.disabledRow]}
                onPress={beginAccountDeletion}
                disabled={accountDeletionState === 'deleting'}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Delete Account"
                accessibilityHint="Permanently deletes your DutySync account after two confirmation steps"
                accessibilityState={{ disabled: accountDeletionState === 'deleting', busy: accountDeletionState === 'deleting' }}
              >
                <View style={s.deleteAccountIcon}>
                  {accountDeletionState === 'deleting'
                    ? <ActivityIndicator color={colors.red} />
                    : <Ionicons name="trash-outline" size={22} color={colors.red} />}
                </View>
                <View style={s.deleteAccountCopy}>
                  <Text style={s.deleteAccountTitle}>{accountDeletionState === 'deleting' ? 'Deleting Account...' : 'Delete Account'}</Text>
                  <Text style={s.deleteAccountSubtitle}>Permanently delete your DutySync account and associated account data.</Text>
                </View>
                {accountDeletionState !== 'deleting' && <Ionicons name="chevron-forward" size={20} color={colors.red} />}
              </TouchableOpacity>
            </PremiumCard>
          </>
        );
      case 'notifications':
        if (session.isViewAsActive) {
          return (
            <PremiumCard>
              <Text style={s.blockTitle}>Notifications on this device</Text>
              <Text style={s.blockSubtitle}>Device notification controls stay tied to your real device and are unavailable in View As.</Text>
            </PremiumCard>
          );
        }
        const permissionDenied = currentDeviceState?.permissionStatus === 'denied';
        const deviceEnabled = currentDeviceState?.enabled === true;
        return (
          <PremiumCard>
            {!currentDeviceState && !demo ? (
              <ActivityIndicator color={colors.coral} style={{ marginVertical: 18 }} />
            ) : (
              <>
                <Text style={s.blockTitle}>Notifications on this device</Text>
                <Text style={s.blockSubtitle}>{permissionDenied ? 'Permission denied' : deviceEnabled ? 'Enabled on this device' : 'Disabled on this device'}</Text>
                <View style={s.settingRow}>
                  <Text style={s.settingLabel}>Notifications on this device</Text>
                  <Switch
                    value={deviceEnabled}
                    onValueChange={updateNotificationsEnabled}
                    disabled={savingNotificationsSetting || demo || permissionDenied}
                    trackColor={{ false: colors.border, true: colors.sage }}
                    thumbColor="#fff"
                  />
                </View>
                {permissionDenied && (
                  <TouchableOpacity style={s.secondaryBtn} onPress={() => Linking.openSettings()} activeOpacity={0.86}>
                    <Text style={s.secondaryBtnText}>Open Settings</Text>
                  </TouchableOpacity>
                )}
                {!!demo && <Text style={s.helperText}>Demo mode does not save notification preferences.</Text>}
              </>
            )}
          </PremiumCard>
        );
      case 'security': {
        if (demo || session.isViewAsActive) {
          return <EmptyBox title="Security settings are unavailable in this mode." />;
        }
        const ready = biometric.availability.reason === 'ready';
        const availabilityText = ready
          ? biometric.availability.strongEnough && biometric.availability.deviceCredentialAvailable
            ? `${biometric.availability.label} is ready, with device credential fallback available.`
            : `${biometric.availability.label} is ready.`
          : biometric.availability.reason === 'not_enrolled'
            ? 'Set up Face ID, Touch ID, fingerprint, or a secure device passcode/PIN first.'
            : biometric.availability.reason === 'weak_only'
              ? 'Set up a secure device PIN, pattern, password, or a strong biometric method first.'
              : Platform.OS === 'web'
                ? 'Available on iPhone and Android.'
                : 'Secure device authentication is unavailable.';
        return (
          <PremiumCard>
            <View style={s.securityHero}>
              <View style={s.securityIcon}>
                <Ionicons name="finger-print-outline" size={25} color={colors.coral} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.blockTitle}>Secure App Unlock</Text>
                <Text style={s.blockSubtitle}>Use Face ID, Touch ID, fingerprint, or your device passcode/PIN when returning to DutySync.</Text>
              </View>
            </View>
            <View style={s.settingRow}>
              <View style={s.securitySettingCopy}>
                <Text style={s.settingLabel}>Secure app unlock</Text>
                <Text style={s.securityStatus}>
                  {biometric.enabled
                    ? biometric.availability.strongEnough && biometric.availability.deviceCredentialAvailable
                      ? `On · ${biometric.availability.label} + device credential fallback`
                      : `On · ${biometric.availability.label}`
                    : availabilityText}
                </Text>
              </View>
              <Switch
                value={biometric.enabled}
                onValueChange={(value) => { void updateBiometricUnlock(value); }}
                disabled={!biometric.hydrated || biometric.busy || (!ready && !biometric.enabled)}
                trackColor={{ false: colors.border, true: colors.sage }}
                thumbColor="#fff"
              />
            </View>
            {biometric.enabled && (
              <TouchableOpacity
                style={s.secondaryBtn}
                onPress={() => { void testBiometricUnlock(); }}
                activeOpacity={0.86}
                disabled={biometric.busy}
              >
                <Text style={s.secondaryBtnText}>{biometric.busy ? 'Verifying...' : 'Test secure unlock'}</Text>
              </TouchableOpacity>
            )}
            <Text style={s.helperText}>Authentication stays with iOS or Android. DutySync never receives your biometric, PIN, pattern, password, or device passcode.</Text>
          </PremiumCard>
        );
      }
      case 'communicationDirectory':
        return renderRowList([
          ...(canViewStaffAndOrienteeDirectories ? [
            {
              key: 'staff-directory',
              title: 'Staff Directory',
              subtitle: 'Search staff contact and work profile details.',
              icon: 'people-circle-outline' as keyof typeof Ionicons.glyphMap,
              onPress: () => navigation.navigate('StaffDirectory', { user }),
            },
            {
              key: 'orientee-directory',
              title: 'Orientee Directory',
              subtitle: 'Search orientee contact and training profile details.',
              icon: 'school-outline' as keyof typeof Ionicons.glyphMap,
              onPress: () => navigation.navigate('OrienteeDirectory', { user }),
            },
          ] : []),
          {
            key: 'rca-directory',
            title: 'RCA Directory',
            subtitle: 'Phones and contacts across RCA.',
            icon: 'call-outline',
            onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'rcaDirectory' }),
          },
          {
            key: 'leave-communication',
            title: 'Leave Communication',
            subtitle: 'Who to contact during and after working hours.',
            icon: 'chatbubbles-outline',
            onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'leaveCommunication' }),
          },
        ]);
      case 'myTools':
        return renderRowList([
          {
            key: 'helpful-tools',
            title: 'Helpful Tools',
            subtitle: 'Open calculators and quick utility tools.',
            icon: 'construct-outline',
            onPress: () => navigation.navigate('HelpfulTools', { user }),
          },
          {
            key: 'app-tour',
            title: 'App Tour',
            subtitle: 'Replay the DutySync introduction screens.',
            icon: 'play-circle-outline',
            onPress: () => navigation.navigate('Onboarding', { user }),
          },
        ]);
      case 'management':
        if (!canViewManagement) return <EmptyBox title="Access restricted" subtitle="This section is available to Line Manager, Operation, and Owner roles." />;
        return renderRowList([
          ...(ownerOrOperation || canViewStaffPersonnelFiles(user?.role) ? [{
            key: 'employee-management',
            title: 'Employee Management',
            subtitle: 'Manage employees and access active staff tools.',
            icon: 'people-outline' as const,
            onPress: () => navigation.navigate('EmployeeManagement', { user }),
          }] : []),
          ...(ownerOrOperation || canViewStaffPersonnelFiles(user?.role) ? [{
            key: 'staff-schedule-lookup',
            title: 'Staff Schedule Lookup',
            subtitle: 'Search and review employee schedule details.',
            icon: 'calendar-outline' as const,
            onPress: () => navigation.navigate('StaffScheduleLookup', { user }),
          },
          {
            key: 'staff-personnel-files',
            title: 'Staff Personnel Files',
            subtitle: 'Search and view employee Personnel File status.',
            icon: 'folder-open-outline' as const,
            onPress: () => navigation.navigate('StaffPersonnelFileLookupScreen', { user }),
          }] : []),
        ]);
      case 'notificationHealth':
        if (!ownerOrOperation) return <EmptyBox title="Access restricted" subtitle="Notification Health is available to Operation and Owner roles." />;
        return <NotificationHealthPanel />;
      case 'operation':
        if (!ownerOrOperation) return <EmptyBox title="Access restricted" subtitle="This section is available to Operation and Owner roles." />;
        return (
          <>
            {renderRowList([
              {
                key: 'operations-portal',
                title: 'Operational Portal',
                subtitle: 'Open the desktop-style operational workspace.',
                icon: 'desktop-outline',
                onPress: () => navigation.navigate('OperationsPortal', { module: 'dashboard' }),
              },
              {
                key: 'upload-schedule',
                title: 'Upload Schedule',
                subtitle: 'Import schedule files manually.',
                icon: 'cloud-upload-outline',
                onPress: () => setRosterModal(true),
              },
              {
                key: 'respiratory-equipment',
                title: 'Respiratory Equipment',
                subtitle: 'Manage devices, lists, and equipment imports.',
                icon: 'barcode-outline',
                onPress: () => navigation.navigate('RespiratoryEquipmentAdmin', { user }),
              },
              {
                key: 'notification-health',
                title: 'Notification Health',
                subtitle: 'See denied permissions, device readiness, and on-duty delivery risk.',
                icon: 'pulse-outline',
                onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'notificationHealth', user }),
              },
              {
                key: 'coverage-settings',
                title: 'Coverage Settings',
                subtitle: 'Manage ideal hours and minimum coverage.',
                icon: 'options-outline',
                onPress: () => navigation.navigate('IdealSettings', { user }),
              },
              {
                key: 'request-settings',
                title: 'Request Settings',
                subtitle: 'Control request submission windows and rules.',
                icon: 'settings-outline',
                onPress: () => navigation.navigate('RequestSettings', { user }),
              },
            ])}
            <RosterImport visible={rosterModal} user={user} onClose={() => setRosterModal(false)} />
          </>
        );
      case 'owner':
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        return renderRowList([
          {
            key: 'executive-showcase',
            title: 'Executive Showcase',
            subtitle: 'Assign a separate employee login a protected 30-minute local sandbox.',
            icon: 'sparkles-outline',
            onPress: () => navigation.navigate('ExecutiveShowcaseControl'),
          },
          {
            key: 'app-control',
            title: 'App Control',
            subtitle: 'Manage releases, maintenance, and announcements.',
            icon: 'options-outline',
            onPress: () => navigation.navigate('AppControl'),
          },
          {
            key: 'broadcast',
            title: 'Broadcast Notification',
            subtitle: 'Send one title and body to a selected employee group.',
            icon: 'megaphone-outline',
            onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'broadcastNotification', user }),
          },
          {
            key: 'access-requests',
            title: 'Access Requests',
            subtitle: 'Review account requests waiting for approval.',
            icon: 'person-add-outline',
            onPress: () => navigation.navigate('AccessRequests', { user }),
          },
          {
            key: 'reset-password',
            title: 'Reset Employee Password',
            subtitle: 'Issue a temporary password for one employee.',
            icon: 'key-outline',
            onPress: () => navigation.navigate('OwnerPasswordReset', { user }),
          },
          {
            key: 'personnel-controls',
            title: 'Personnel File Controls',
            subtitle: 'Choose what blocks Swap and Days Off.',
            icon: 'shield-checkmark-outline',
            onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'personnelFileControls', user }),
          },
        ]);
      case 'policies':
        return renderRowList([
          {
            key: 'privacy-policy',
            title: 'Privacy Policy',
            subtitle: 'Open the DutySync Privacy Policy.',
            icon: 'lock-closed-outline',
            onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),
          },
          {
            key: 'user-policy',
            title: 'User Policy',
            subtitle: 'Open the DutySync User Policy.',
            icon: 'document-text-outline',
            onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),
          },
        ]);
      case 'about':
        return (
          <>
            <PremiumCard>
              <FieldRow label="App" value="DutySync" />
              <FieldRow label="Version" value={`${Application.nativeApplicationVersion || 'App'} (${Application.nativeBuildVersion || 'Build'})`} />
              <FieldRow label="Role Access" value={canUseDashboard(user?.role) ? 'Dashboard enabled' : 'Standard employee access'} />
            </PremiumCard>
            {renderRowList([
              {
                key: 'about-resource',
                title: 'About DutySync',
                subtitle: 'Support contact and product details.',
                icon: 'information-circle-outline',
                onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'about' }),
              },
            ])}
          </>
        );
      case 'broadcastNotification':
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        return (
          <PremiumCard>
            <Text style={s.blockTitle}>Broadcast Notification</Text>
            <Text style={s.blockSubtitle}>Send one title and body to all active employees or a selected management group.</Text>
            <TextInput
              value={broadcastTitle}
              onChangeText={setBroadcastTitle}
              placeholder="Title"
              placeholderTextColor={colors.mutedText}
              style={s.input}
            />
            <TextInput
              value={broadcastBody}
              onChangeText={setBroadcastBody}
              placeholder="Message"
              placeholderTextColor={colors.mutedText}
              multiline
              style={[s.input, s.textarea]}
            />
            <View style={s.scopeWrap}>
              {[
                { key: 'all', label: 'All' },
                { key: 'supervisor', label: 'Supervisor' },
                { key: 'line_manager', label: 'Line Manager' },
                { key: 'operation', label: 'Operation' },
              ].map((item) => (
                <TouchableOpacity
                  key={item.key}
                  style={[s.scopeChip, broadcastTargetScope === item.key && s.scopeChipActive]}
                  onPress={() => setBroadcastTargetScope(item.key as any)}
                  activeOpacity={0.88}
                >
                  <Text style={[s.scopeChipText, broadcastTargetScope === item.key && s.scopeChipTextActive]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {loadingBroadcastPreview ? (
              <ActivityIndicator color={colors.coral} style={{ marginVertical: 10 }} />
            ) : broadcastPreview ? (
              <View style={s.previewBox}>
                <Text style={s.previewTitle}>{broadcastPreview.eligibleCount} eligible, {broadcastPreview.excludedCount} excluded</Text>
                {Object.entries(broadcastPreview.excludedReasons).map(([reason, count]) => (
                  <Text key={reason} style={s.previewReason}>{reason.replace(/_/g, ' ')}: {count}</Text>
                ))}
              </View>
            ) : null}
            {!!broadcastPreviewError && <Text style={s.previewError}>{broadcastPreviewError}</Text>}
            <TouchableOpacity style={[s.primaryBtn, (broadcasting || !broadcastPreviewVerified) && { opacity: 0.65 }]} onPress={sendBroadcast} disabled={broadcasting || !broadcastPreviewVerified} activeOpacity={0.88}>
              {broadcasting ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Send to Selected Group</Text>}
            </TouchableOpacity>
          </PremiumCard>
        );
      case 'personnelFileControls':
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        return (
          <PremiumCard>
            {loadingPersonnelFileControls ? (
              <ActivityIndicator color={colors.coral} style={{ marginVertical: 18 }} />
            ) : (
              <>
                <Text style={s.blockTitle}>Link Personnel File with Requests</Text>
                <Text style={s.blockSubtitle}>Choose which actions are blocked when a required blocking certificate is missing or expired.</Text>
                <SettingRow
                  label="Link Personnel File with Swap"
                  value={personnelFileControls.blockSwap}
                  disabled={savingPersonnelFileControls}
                  onValueChange={(value: boolean) => savePersonnelFileControls({ blockSwap: value })}
                />
                <SettingRow
                  label="Link Personnel File with Days Off"
                  value={personnelFileControls.blockDaysOff}
                  disabled={savingPersonnelFileControls}
                  onValueChange={(value: boolean) => savePersonnelFileControls({ blockDaysOff: value })}
                />

                <View style={s.subsection}>
                  <Text style={s.subsectionTitle}>Blocking Certificates</Text>
                  <Text style={s.helperText}>Expired or missing records below can block Swap or Days Off when enabled.</Text>
                  {Object.entries(PERSONNEL_BLOCKING_CERTIFICATE_LABELS).map(([key, label]) => (
                    <SettingRow
                      key={key}
                      label={label}
                      value={personnelFileControls.blockingCertificateKeys[key] !== false}
                      disabled={savingPersonnelFileControls}
                      onValueChange={(value: boolean) =>
                        savePersonnelFileControls({
                          blockingCertificateKeys: {
                            [key]: value,
                          },
                        })
                      }
                    />
                  ))}
                </View>
              </>
            )}
          </PremiumCard>
        );
      default:
        return <EmptyBox title="Not available" subtitle="This section is not ready yet." />;
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
        <ScrollView
          contentContainerStyle={[ui.scroll, { paddingBottom: Math.max(insets.bottom + 96, 120) }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        >
          <View style={s.headerRow}>
            <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.86} hitSlop={TAP_HIT_SLOP}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={s.kicker}>DutySync</Text>
              <Text style={s.title}>{groupMeta.title}</Text>
              <Text style={s.subtitle}>{groupMeta.subtitle}</Text>
            </View>
          </View>

          {renderGroupContent()}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 18,
  },
  backBtn: {
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    ...shadow.soft,
  },
  kicker: {
    color: colors.coral,
    fontSize: 13,
    fontWeight: '900',
  },
  title: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  subtitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 3,
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 64,
    paddingVertical: 8,
  },
  actionIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
  },
  actionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
  },
  actionSubtitle: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(16,33,61,0.07)',
    marginVertical: 4,
  },
  accountSectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginTop: 22,
    marginBottom: 10,
  },
  deleteAccountRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  disabledRow: {
    opacity: 0.65,
  },
  deleteAccountIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: colors.redSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteAccountCopy: {
    flex: 1,
    minWidth: 0,
  },
  deleteAccountTitle: {
    color: colors.red,
    fontSize: 16,
    fontWeight: '900',
  },
  deleteAccountSubtitle: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 4,
  },
  blockTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 6,
  },
  securityHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  securityIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
  },
  securitySettingCopy: {
    flex: 1,
    paddingRight: 14,
  },
  securityStatus: {
    marginTop: 4,
    color: colors.mutedText,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  blockSubtitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 14,
  },
  settingRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(16,33,61,0.07)',
    paddingVertical: 10,
  },
  settingLabel: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 19,
  },
  helperText: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 8,
  },
  input: {
    minHeight: 56,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 12,
  },
  textarea: {
    minHeight: 120,
    paddingTop: 16,
    textAlignVertical: 'top',
  },
  scopeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  scopeChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  scopeChipActive: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  scopeChipText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '900',
  },
  scopeChipTextActive: {
    color: '#fff',
  },
  previewBox: { borderRadius: 16, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 12 },
  previewTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 6 },
  previewReason: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, textTransform: 'capitalize' },
  previewError: { color: colors.red, fontSize: 12, fontWeight: '800', lineHeight: 17, marginBottom: 12 },
  primaryBtn: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '900',
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryBtnText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '900',
  },
  subsection: {
    marginTop: 18,
    borderTopWidth: 1,
    borderTopColor: 'rgba(16,33,61,0.08)',
    paddingTop: 16,
  },
  subsectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 6,
  },
});
