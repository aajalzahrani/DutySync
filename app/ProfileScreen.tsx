import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { AppHeader, PremiumCard, getInitials, roleKey, ui } from './DutySyncUI';
import { colors, shadow } from './theme';
import { canViewStaffPersonnelFiles } from './personnelFileService';
import { canUseMobileSchedulingOperations } from './mobileSchedulingOperations';
import { isDemoUser } from './demoData';
import { useAppSession } from './session/AppSessionContext';
import { useDemoMode } from './demo/DemoModeContext';
import { canSeeEducationalManagementEntry } from './educationalActivities/educationalActivityGovernance';
import ViewAsSheet from './viewAs/ViewAsSheet';
import OperationsPulseContent from './operationsPulse/OperationsPulseContent';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';

type GroupRow = {
  key: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  visible: boolean;
  featured?: boolean;
};

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

const SECTION_DEFS = [
  { title: 'Personal', keys: ['myProfile', 'security', 'notifications'] },
  { title: 'Work Tools', keys: ['communicationDirectory', 'education', 'myTools', 'management'] },
  { title: 'Administration', keys: ['viewAs', 'operation', 'schedulingEngine', 'owner'] },
  { title: 'Support', keys: ['resetDemo', 'policies', 'about'] },
];

function formatRoleLabel(role?: string) {
  const value = String(role || 'Employee').replace(/_/g, ' ').trim();
  if (!value) return 'Employee';
  return value
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

export default function ProfileScreen({ navigation, route }: any) {
  const session = useAppSession();
  const { signOutSafely, verificationStatus } = session;
  const demoMode = useDemoMode();
  const [viewAsOpen, setViewAsOpen] = useState(false);
  const [profileView, setProfileView] = useState<'profile' | 'pulse'>('profile');
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const showcase = session.isShowcaseActive;
  const showcaseFeatures = session.showcaseConfig?.features;
  const insets = useSafeAreaInsets();
  const normalizedRole = roleKey(user?.role);
  const verifiedForManagement = isDemoUser(user) || verificationStatus === 'verified';
  const ownerOrOperation = verifiedForManagement && ['owner', 'operation'].includes(normalizedRole);
  const ownerOnly = verifiedForManagement && normalizedRole === 'owner';
  const showSchedulingEngine = canUseMobileSchedulingOperations(ownerOrOperation);
  const canViewEducationManagement = verifiedForManagement
    && (!showcase || showcaseFeatures?.education === true)
    && canSeeEducationalManagementEntry(user?.role);
  const canViewManagement = verifiedForManagement && (
    ownerOrOperation
    || canViewStaffPersonnelFiles(user?.role)
  );

  const groups = useMemo<GroupRow[]>(
    () => [
      {
        key: 'myProfile',
        title: 'My Profile',
        subtitle: 'Employee ID, line manager, and app details.',
        icon: 'person-circle-outline',
        visible: true,
      },
      {
        key: 'security',
        title: 'Security',
        subtitle: 'App unlock and device security.',
        icon: 'finger-print-outline',
        visible: !demo && !session.isViewAsActive,
      },
      {
        key: 'notifications',
        title: 'Notifications',
        subtitle: 'Manage device push alerts for your account.',
        icon: 'notifications-outline',
        visible: true,
      },
      {
        key: 'communicationDirectory',
        title: 'Communication Directory',
        subtitle: 'RCA Directory and Leave Communication.',
        icon: 'call-outline',
        visible: !showcase,
      },
      {
        key: 'education',
        title: 'Educational Activities',
        subtitle: 'Plan, manage and run learning activities.',
        icon: 'school-outline',
        visible: canViewEducationManagement,
        featured: true,
      },
      {
        key: 'myTools',
        title: 'My Tools',
        subtitle: 'Helpful Tools and App Tour.',
        icon: 'construct-outline',
        visible: !showcase,
      },
      {
        key: 'management',
        title: 'Management Tools',
        subtitle: 'Employee tools, schedule lookup, and Personnel Files.',
        icon: 'people-outline',
        visible: canViewManagement && !showcase,
      },
      {
        key: 'viewAs',
        title: 'View As',
        subtitle: 'Preview DutySync by role or employee in read-only mode.',
        icon: 'eye-outline',
        visible: session.canUseViewAs && !session.isViewAsActive,
      },
      {
        key: 'operation',
        title: 'Operation',
        subtitle: 'Portal, schedule upload, and operational settings.',
        icon: 'layers-outline',
        visible: ownerOrOperation,
      },
      {
        key: 'schedulingEngine',
        title: 'Schedule Builder',
        subtitle: 'Build a staff schedule for a selected period.',
        icon: 'calendar-outline',
        visible: showSchedulingEngine,
      },
      {
        key: 'owner',
        title: 'Owner',
        subtitle: 'Broadcasts, access requests, reset password, and Personnel File controls.',
        icon: 'shield-checkmark-outline',
        visible: ownerOnly,
      },
      {
        key: 'resetDemo',
        title: showcase ? 'Reset Showcase Data' : 'Reset Demo Data',
        subtitle: showcase ? 'Restore the original local showcase records.' : 'Restore the original Demo records.',
        icon: 'refresh-circle-outline',
        visible: demo,
      },
      {
        key: 'policies',
        title: 'Policies',
        subtitle: 'Privacy Policy and User Policy.',
        icon: 'document-text-outline',
        visible: true,
      },
      {
        key: 'about',
        title: 'About',
        subtitle: `DutySync ${Application.nativeApplicationVersion || 'App'} (${
          Application.nativeBuildVersion || 'Build'
        })`,
        icon: 'information-circle-outline',
        visible: true,
      },
    ],
    [canViewEducationManagement, canViewManagement, demo, ownerOnly, ownerOrOperation, session.canUseViewAs, session.isViewAsActive, showcase, showSchedulingEngine],
  );

  const groupByKey = useMemo(
    () =>
      groups.reduce<Record<string, GroupRow>>((acc, group) => {
        acc[group.key] = group;
        return acc;
      }, {}),
    [groups],
  );

  const sections = useMemo(
    () =>
      SECTION_DEFS.map((section) => ({
        title: section.title,
        rows: section.keys
          .map((key) => groupByKey[key])
          .filter((group): group is GroupRow => Boolean(group?.visible)),
      })).filter((section) => section.rows.length > 0),
    [groupByKey],
  );

  const displayName = user?.fullName || user?.employeeName || 'DutySync User';
  const employeeId = user?.employeeId || user?.employeeNumber || 'Not available';
  const roleLabel = formatRoleLabel(user?.role);
  const appVersion = `${Application.nativeApplicationVersion || '1.0.0'} (${
    Application.nativeBuildVersion || '1'
  })`;

  useEffect(() => {
    if (!ownerOrOperation && profileView === 'pulse') setProfileView('profile');
  }, [ownerOrOperation, profileView]);

  function renderProfileTabs() {
    if (!ownerOrOperation) return null;
    return (
      <View style={s.profileTabs} accessibilityRole="tablist">
        <TouchableOpacity
          style={[s.profileTab, profileView === 'profile' && s.profileTabActive]}
          onPress={() => setProfileView('profile')}
          activeOpacity={0.86}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="tab"
          accessibilityState={{ selected: profileView === 'profile' }}
          accessibilityLabel="Profile view"
        >
          <Ionicons name="person-outline" size={18} color={profileView === 'profile' ? colors.white : colors.mutedText} />
          <Text style={[s.profileTabText, profileView === 'profile' && s.profileTabTextActive]}>Profile</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.profileTab, profileView === 'pulse' && s.profileTabActive]}
          onPress={() => setProfileView('pulse')}
          activeOpacity={0.86}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="tab"
          accessibilityState={{ selected: profileView === 'pulse' }}
          accessibilityLabel="Operations Pulse report"
        >
          <Ionicons name="pulse-outline" size={18} color={profileView === 'pulse' ? colors.white : colors.coral} />
          <Text style={[s.profileTabText, profileView === 'pulse' && s.profileTabTextActive]}>Pulse</Text>
        </TouchableOpacity>
      </View>
    );
  }

  function openGroup(group: GroupRow) {
    if (group.key === 'viewAs') {
      setViewAsOpen(true);
      return;
    }
    if (group.key === 'resetDemo') {
      Alert.alert(showcase ? 'Reset Showcase Data?' : 'Reset Demo Data?', showcase ? 'This restores the original local showcase records.' : 'This restores the original Demo records.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: showcase ? session.resetExecutiveShowcaseData : demoMode.resetDemoData },
      ]);
      return;
    }
    if (group.key === 'schedulingEngine') {
      navigation.navigate('ScheduleBuilder', { user });
      return;
    }
    if (group.key === 'education') {
      navigation.navigate('EducationalActivityManagement', { user, entrySource: 'profile' });
      return;
    }

    navigation.navigate('ProfileGroupDetail', { groupKey: group.key, user });
  }

  async function handleLogout() {
    if (session.isAssignedShowcaseSession) {
      await signOutSafely({ force: true });
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
      return;
    }
    if (session.isShowcaseActive) {
      Alert.alert('Executive Showcase is active', 'End the Owner preview from the top banner before signing out of your real account.');
      return;
    }
    if (session.isViewAsActive) {
      Alert.alert('View As is read-only', 'Exit View As before signing out of your real account.');
      return;
    }
    await signOutSafely();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  }

  function renderGroupRow(group: GroupRow) {
    return (
      <TouchableOpacity
        style={[s.hubRow, group.featured && s.hubRowFeatured]}
        activeOpacity={0.88}
        delayPressIn={0}
        hitSlop={TAP_HIT_SLOP}
        onPress={() => openGroup(group)}
      >
        <View style={[s.hubIconWrap, group.featured && s.hubIconWrapFeatured]}>
          <Ionicons name={group.icon} size={21} color={group.featured ? colors.purple : colors.coral} />
        </View>
        <View style={s.hubBody}>
          <Text style={s.hubTitle}>{group.title}</Text>
          <Text style={s.hubSubtitle}>{group.subtitle}</Text>
        </View>
        <Ionicons name="chevron-forward" size={21} color={group.featured ? colors.purple : colors.mutedText} />
      </TouchableOpacity>
    );
  }

  if (profileView === 'pulse' && ownerOrOperation) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.pulseHeaderWrap}>
          <AppHeader title="Profile" subtitle="Account and operations intelligence" user={user} />
          {renderProfileTabs()}
        </View>
        <View style={s.pulseBody}>
          <OperationsPulseContent
            user={user}
            navigation={navigation}
            embedded
            contentBottomPadding={getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true })}
          />
        </View>
        <ViewAsSheet visible={viewAsOpen} onClose={() => setViewAsOpen(false)} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[
          s.scrollContent,
          { paddingBottom: getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true }) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader title="Profile" subtitle="Account and tools" user={user} />
        {renderProfileTabs()}

        <PremiumCard style={s.identityCard}>
          <View style={s.identityTop}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{getInitials(displayName)}</Text>
            </View>
            <View style={s.identityCopy}>
              <Text style={s.identityName} numberOfLines={2}>
                {displayName}
              </Text>
              <View style={s.roleBadge}>
                <Text style={s.roleBadgeText}>{roleLabel}</Text>
              </View>
            </View>
          </View>

          <View style={s.identityMetaRow}>
            <View style={s.identityMetaItem}>
              <Text style={s.metaLabel}>Employee ID</Text>
              <Text style={s.metaValue} numberOfLines={1}>
                {employeeId}
              </Text>
            </View>
            <View style={s.identityMetaDivider} />
            <View style={s.identityMetaItem}>
              <Text style={s.metaLabel}>App Version</Text>
              <Text style={s.metaValue} numberOfLines={1}>
                {appVersion}
              </Text>
            </View>
          </View>
        </PremiumCard>

        {sections.map((section) => (
          <View key={section.title} style={s.sectionWrap}>
            <Text style={s.sectionLabel}>{section.title}</Text>
            <PremiumCard style={s.sectionCard}>
              {section.rows.map((group, index) => (
                <View key={group.key}>
                  {renderGroupRow(group)}
                  {index < section.rows.length - 1 && <View style={s.rowDivider} />}
                </View>
              ))}
            </PremiumCard>
          </View>
        ))}

        <TouchableOpacity
          style={s.logoutButton}
          activeOpacity={0.88}
          delayPressIn={0}
          hitSlop={TAP_HIT_SLOP}
          onPress={handleLogout}
        >
          <Ionicons name="log-out-outline" size={21} color={colors.red} />
          <Text style={s.logoutText}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
      <ViewAsSheet visible={viewAsOpen} onClose={() => setViewAsOpen(false)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  pulseHeaderWrap: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  pulseBody: {
    flex: 1,
  },
  profileTabs: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    marginBottom: 14,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    ...shadow.soft,
  },
  profileTab: {
    flex: 1,
    minHeight: 46,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  profileTabActive: {
    backgroundColor: colors.navy,
  },
  profileTabText: {
    color: colors.mutedText,
    fontSize: 13.5,
    fontWeight: '900',
  },
  profileTabTextActive: {
    color: colors.white,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  identityCard: {
    padding: 16,
    marginBottom: 14,
    backgroundColor: colors.navy,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.soft,
  },
  avatarText: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '900',
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
  },
  identityName: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 27,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  roleBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '900',
  },
  identityMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.14)',
  },
  identityMetaItem: {
    flex: 1,
    minWidth: 0,
  },
  identityMetaDivider: {
    width: 1,
    height: 34,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginHorizontal: 12,
  },
  metaLabel: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 4,
  },
  metaValue: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
  sectionWrap: {
    marginBottom: 16,
  },
  sectionLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
    textTransform: 'uppercase',
  },
  sectionCard: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    paddingVertical: 10,
  },
  hubRowFeatured: {
    marginVertical: 4,
    marginHorizontal: -4,
    paddingHorizontal: 10,
    borderRadius: 19,
    backgroundColor: '#F7F4FF',
    borderWidth: 1,
    borderColor: '#E2DBFF',
  },
  hubIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 15,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubIconWrapFeatured: {
    backgroundColor: '#ECE7FF',
    borderWidth: 1,
    borderColor: '#DCD3FF',
  },
  hubBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  hubTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  hubSubtitle: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 16,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.lightBorder,
    marginLeft: 54,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    padding: 17,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.redSoft,
    backgroundColor: colors.redSoft,
    marginTop: 6,
  },
  logoutText: {
    color: colors.red,
    fontSize: 17,
    fontWeight: '900',
  },
});



