import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { doc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { POLICY_VERSION, PRIVACY_POLICY_TEXT, USER_POLICY_TEXT } from './policy';
import { hasCompletedOnboarding } from './onboarding';
import { useAppSession } from './session/AppSessionContext';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { setDoc } from './viewAs/guardedFirestore';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

export default function PrivacyPolicyScreen({ navigation, route, user: propUser, requireAccept = false, onAccept }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.privacy);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const { currentUser, setSessionUser } = useAppSession();
  const user = currentUser || propUser || route?.params?.user || {};
  const mustAccept = requireAccept || route?.params?.requireAccept;
  const [saving, setSaving] = useState(false);

  function getPostPolicyDestination(nextUser: any) {
    const role = String(nextUser?.role || '').trim().toLowerCase();
    if (Platform.OS === 'web' && ['owner', 'operation'].includes(role)) {
      return { name: 'OperationsPortal', params: { module: 'dashboard' } };
    }
    return { name: 'MainTabs', params: { user: nextUser, screen: 'HomeTab' } };
  }

  async function acceptPolicy() {
    if (!user?.employeeId && !user?.id) {
      Alert.alert('Missing profile', 'Please sign in again before accepting the policy.');
      navigation?.reset?.({ index: 0, routes: [{ name: 'Login' }] });
      return;
    }

    try {
      setSaving(true);
      const updatedUser = {
        ...user,
        policyAcceptedVersion: POLICY_VERSION,
        privacyAcceptedVersion: POLICY_VERSION,
        policyAcceptedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'employees', user.id || user.employeeId), {
        policyAcceptedVersion: POLICY_VERSION,
        privacyAcceptedVersion: POLICY_VERSION,
        policyAcceptedAt: serverTimestamp(),
      }, { merge: true });
      await setSessionUser(updatedUser, 'verified');
      if (onAccept) onAccept(updatedUser);
      else if (await hasCompletedOnboarding()) {
        const next = getPostPolicyDestination(updatedUser);
        navigation?.replace?.(next.name, next.params);
      } else {
        navigation?.replace?.('Onboarding', { user: updatedUser });
      }
    } catch (error) {
      console.log('Policy accept error:', error);
      Alert.alert('Could not save acceptance', 'Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: 110 }]} showsVerticalScrollIndicator={false}>
        <ProfileJourneyHero
          title="Privacy & User Policy"
          subtitle="DutySync privacy, authorized-use, and user responsibility terms."
          eyebrow={`POLICY · VERSION ${POLICY_VERSION}`}
          kind="policies"
          tone="lavender"
          onBack={!mustAccept ? () => goBackOrFallback(navigation, APP_HOME_FALLBACK) : undefined}
        />

        {mustAccept && (
          <View style={s.notice}>
            <Ionicons name="shield-checkmark-outline" size={22} color={colors.coral} />
            <Text style={s.noticeText}>Please review and accept the policy before using DutySync.</Text>
          </View>
        )}

        <PolicyBlock icon="lock-closed-outline" title="Privacy Policy" text={PRIVACY_POLICY_TEXT} />
        <PolicyBlock icon="document-text-outline" title="User Policy" text={USER_POLICY_TEXT} />

        <PremiumCard style={s.summaryCard}>
          <Text style={s.summaryTitle}>By continuing, you agree that:</Text>
          <PolicyPoint text="DutySync is for authorized official use only." />
          <PolicyPoint text="Employee, schedule, request, booking, report, and directory data must not be shared outside approved work purposes." />
          <PolicyPoint text="Your access and actions are limited to your assigned role." />
          <PolicyPoint text="Incorrect data should be reported to Operation or Owner for correction." />
        </PremiumCard>

        {mustAccept ? (
          <TouchableOpacity style={[s.acceptBtn, saving && { opacity: 0.65 }]} onPress={acceptPolicy} disabled={saving} activeOpacity={0.88}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.acceptText}>I Accept and Continue</Text>}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={s.closeBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel="Close policy">
            <Text style={s.closeText}>Close</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function PolicyBlock({ icon, title, text }: { icon: any; title: string; text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.privacy);
  const s = appearance.styles;
  return (
    <PremiumCard>
      <View style={s.blockHead}>
        <View style={s.blockIcon}><Ionicons name={icon} size={20} color={colors.coral} /></View>
        <Text style={s.cardTitle}>{title}</Text>
      </View>
      <Text style={s.text}>{text}</Text>
    </PremiumCard>
  );
}

function PolicyPoint({ text }: { text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.privacy);
  const s = appearance.styles;
  return (
    <View style={s.pointRow}>
      <Ionicons name="checkmark-circle" size={17} color={colors.sage} />
      <Text style={s.pointText}>{text}</Text>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 900, alignSelf: 'center', paddingTop: 10 },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900', lineHeight: 31 },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.coralSoft, borderRadius: 20, padding: 14, marginBottom: 14 },
  noticeText: { color: colors.text, fontSize: 13, fontWeight: '900', lineHeight: 19, flex: 1 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  blockIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', flex: 1 },
  text: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 22 },
  summaryCard: { backgroundColor: '#fff' },
  summaryTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  pointRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 8 },
  pointText: { color: colors.text, fontSize: 13, fontWeight: '800', lineHeight: 19, flex: 1 },
  acceptBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  acceptText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  closeBtn: { minHeight: 54, borderRadius: 19, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text, fontSize: 14, fontWeight: '900' },
});
