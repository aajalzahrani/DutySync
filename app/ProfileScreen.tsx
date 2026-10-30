import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { resolvePremiumCardTone } from './appearance/premiumCardTones';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { roleKey, useDutySyncUI } from './DutySyncUI';
import { colors, shadow } from './theme';
import { canViewStaffPersonnelFiles } from './personnelFileService';
import { canUseMobileSchedulingOperations } from './mobileSchedulingOperations';
import { isDemoUser } from './demoData';
import { useAppSession } from './session/AppSessionContext';
import { useDemoMode } from './demo/DemoModeContext';
import ViewAsSheet from './viewAs/ViewAsSheet';
import OperationsPulseContent from './operationsPulse/OperationsPulseContent';
import AdaptiveGrid from './components/AdaptiveGrid';
import { getResponsiveColumnCount, getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import TimeBalanceEntryCard from './timeBalance/TimeBalanceEntryCard';
import PremiumAppearanceModeSelector from './appearance/PremiumAppearanceModeSelector';
import {
  ProfileIdentityOrbitGraphic,
  ProfileInstrumentGraphic,
  type ProfileInstrumentKind,
} from './profile/ProfilePremiumVisuals';

type GroupRow = {
  key: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  visible: boolean;
  featured?: boolean;
};

type TileTone = 'blue' | 'sage' | 'coral' | 'lavender' | 'teal' | 'amber';

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

function formatRoleLabel(role?: string) {
  const value = String(role || 'Employee').replace(/_/g, ' ').trim();
  if (!value) return 'Employee';
  return value
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function formatRunningUpdateDate(value: Date | null) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return 'Not available';
  return value.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const TILE_TONES: Record<TileTone, { bg: string; border: string; iconBg: string; fg: string }> = {
  blue: { bg: '#F1F7FF', border: '#D7E5F8', iconBg: '#E3EEFF', fg: '#345EA8' },
  sage: { bg: '#F1F8F3', border: '#D8E9DC', iconBg: '#E2F1E5', fg: '#3C835D' },
  coral: { bg: '#FFF3EF', border: '#F2D6CE', iconBg: '#FFE4DC', fg: '#C65B4E' },
  lavender: { bg: '#F7F4FF', border: '#E1DCF8', iconBg: '#ECE7FF', fg: '#6651C7' },
  teal: { bg: '#EFF9F8', border: '#D4EAE8', iconBg: '#DEF1EF', fg: '#278783' },
  amber: { bg: '#FFF8EA', border: '#F2DFB9', iconBg: '#FFF0CD', fg: '#A96E17' },
};

export default function ProfileScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const { resolved } = usePremiumAppearance();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/ProfileScreen.tsx']);
  const ui = useDutySyncUI();
  const session = useAppSession();
  const { signOutSafely, verificationStatus } = session;
  const demoMode = useDemoMode();
  const [viewAsOpen, setViewAsOpen] = useState(false);
  const [releaseInfoOpen, setReleaseInfoOpen] = useState(false);
  const [profileView, setProfileView] = useState<'profile' | 'pulse'>('profile');
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const showcase = session.isShowcaseActive;
  const showcaseFeatures = session.showcaseConfig?.features;
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const normalizedRole = roleKey(user?.role);
  const verifiedForManagement = isDemoUser(user) || verificationStatus === 'verified';
  const ownerOrOperation = verifiedForManagement && ['owner', 'operation'].includes(normalizedRole);
  const ownerOnly = verifiedForManagement && normalizedRole === 'owner';
  const showSchedulingEngine = canUseMobileSchedulingOperations(ownerOrOperation);
  const canViewManagement = verifiedForManagement && (
    ownerOrOperation
    || canViewStaffPersonnelFiles(user?.role)
  );

  const runningUpdateId = String(Updates.updateId || '').trim();
  const runningUpdateShort = runningUpdateId ? runningUpdateId.slice(0, 8) : (Updates.isEmbeddedLaunch ? 'Built-in' : 'Unavailable');
  const runningRuntimeVersion = String(Updates.runtimeVersion || '').trim();
  const runningChannel = String(Updates.channel || '').trim();
  const runningUpdateCreatedAt = formatRunningUpdateDate(Updates.createdAt instanceof Date ? Updates.createdAt : null);
  const runningUpdateSource = Updates.isEmergencyLaunch
    ? 'Recovery version'
    : Updates.isEmbeddedLaunch
      ? 'Built-in version'
      : 'Downloaded update';

  const groups = useMemo<GroupRow[]>(
    () => [
      {
        key: 'myProfile',
        title: 'My Details',
        subtitle: 'Employee ID, line manager, and account details.',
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
        subtitle: 'Device push alerts and preferences.',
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
        key: 'myTools',
        title: 'My Tools',
        subtitle: 'Helpful Tools and App Tour.',
        icon: 'construct-outline',
        visible: !showcase,
      },
      {
        key: 'management',
        title: 'Management',
        subtitle: 'Employee tools, schedule lookup, and Personnel Files.',
        icon: 'people-outline',
        visible: canViewManagement && !showcase,
      },
      {
        key: 'viewAs',
        title: 'View As',
        subtitle: 'Preview DutySync by role or employee.',
        icon: 'eye-outline',
        visible: session.canUseViewAs && !session.isViewAsActive,
      },
      {
        key: 'operation',
        title: 'Operations',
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
        title: 'Owner Space',
        subtitle: 'Broadcasts, access requests, reset password, and Personnel File controls.',
        icon: 'shield-checkmark-outline',
        visible: ownerOnly,
      },
      {
        key: 'contactUs',
        title: 'Contact us',
        subtitle: 'For technical issues related to DutySync only.',
        icon: 'help-buoy-outline',
        visible: !demo && !session.isViewAsActive && !showcase,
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
        title: 'About DutySync',
        subtitle: `App ${Application.nativeApplicationVersion || 'App'} · Update ${runningUpdateShort}`,
        icon: 'information-circle-outline',
        visible: true,
      },
    ],
    [canViewManagement, demo, ownerOnly, ownerOrOperation, runningUpdateShort, session.canUseViewAs, session.isViewAsActive, showcase, showSchedulingEngine],
  );

  const groupByKey = useMemo(
    () =>
      groups.reduce<Record<string, GroupRow>>((acc, group) => {
        acc[group.key] = group;
        return acc;
      }, {}),
    [groups],
  );

  const visibleGroups = (keys: string[]) => keys
    .map((key) => groupByKey[key])
    .filter((group): group is GroupRow => Boolean(group?.visible));

  const mySpaceGroups = visibleGroups(['myProfile', 'security', 'notifications']);
  const workspaceGroups = visibleGroups(['communicationDirectory', 'myTools']);
  const managementGroup = groupByKey.management?.visible ? groupByKey.management : null;
  const operationGroup = groupByKey.operation?.visible ? groupByKey.operation : null;
  const adminGroups = visibleGroups(['viewAs', 'schedulingEngine', 'owner']);
  const supportGroups = visibleGroups(['contactUs', 'resetDemo', 'policies', 'about']);

  const displayName = user?.fullName || user?.employeeName || 'DutySync User';
  const employeeId = user?.employeeId || user?.employeeNumber || 'Not available';
  const roleLabel = formatRoleLabel(user?.role);
  const compactHero = width < 370 || fontScale > 1.16;
  const phoneTileRhythm = width < 600 || fontScale > 1.12;
  const profileTileColumns = getResponsiveColumnCount({
    containerWidth: Math.min(Math.max(width - 36, 0), 980),
    gap: 10,
    minItemWidth: 148,
    maxColumns: phoneTileRhythm ? 2 : 3,
    itemCount: 3,
    fontScale,
  });
  const singleColumnTileRhythm = profileTileColumns === 1;

  useEffect(() => {
    if (!ownerOrOperation && profileView === 'pulse') setProfileView('profile');
  }, [ownerOrOperation, profileView]);

  function renderProfileTabs(onDark = false) {
    if (!ownerOrOperation) return null;
    return (
      <View style={[s.profileTabs, onDark && s.profileTabsDark]} accessibilityRole="tablist">
        <TouchableOpacity
          style={[s.profileTab, profileView === 'profile' && (onDark ? s.profileTabActiveLight : s.profileTabActive)]}
          onPress={() => setProfileView('profile')}
          activeOpacity={0.86}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="tab"
          accessibilityState={{ selected: profileView === 'profile' }}
          accessibilityLabel="Profile view"
        >
          <Ionicons
            name="person-outline"
            size={17}
            color={profileView === 'profile' ? (onDark ? appearanceColor(colors.navy, 'text') : colors.white) : (onDark ? '#D9E7F9' : appearanceColor(colors.mutedText, 'secondary'))}
          />
          <Text
            style={[
              s.profileTabText,
              onDark && s.profileTabTextDark,
              profileView === 'profile' && (onDark ? s.profileTabTextActiveLight : s.profileTabTextActive),
            ]}
          >
            Profile
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.profileTab, profileView === 'pulse' && (onDark ? s.profileTabActiveLight : s.profileTabActive)]}
          onPress={() => setProfileView('pulse')}
          activeOpacity={0.86}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="tab"
          accessibilityState={{ selected: profileView === 'pulse' }}
          accessibilityLabel="Operations Pulse report"
        >
          <Ionicons
            name="pulse-outline"
            size={17}
            color={profileView === 'pulse' ? (onDark ? appearanceColor(colors.navy, 'text') : colors.white) : (onDark ? '#B9EBCF' : appearanceColor(colors.coral, 'accent'))}
          />
          <Text
            style={[
              s.profileTabText,
              onDark && s.profileTabTextDark,
              profileView === 'pulse' && (onDark ? s.profileTabTextActiveLight : s.profileTabTextActive),
            ]}
          >
            Pulse
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  function openGroup(group: GroupRow) {
    if (group.key === 'about') {
      setReleaseInfoOpen(true);
      return;
    }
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
      Alert.alert('View As', 'Exit View As before signing out.');
      return;
    }
    await signOutSafely();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  }

  function renderSectionHeading(icon: keyof typeof Ionicons.glyphMap, title: string, subtitle?: string) {
    return (
      <View style={s.sectionHeading}>
        <View style={s.sectionHeadingIcon}>
          <Ionicons name={icon} size={16} color={appearanceColor(colors.navy, 'text')} />
        </View>
        <View style={s.sectionHeadingCopy}>
          <Text style={s.sectionHeadingTitle}>{title}</Text>
          {!!subtitle && <Text style={s.sectionHeadingSubtitle}>{subtitle}</Text>}
        </View>
      </View>
    );
  }

  function renderInstrumentTile(
    group: GroupRow,
    tone: TileTone,
    kind: ProfileInstrumentKind,
    wide = false,
  ) {
    const t = resolvePremiumCardTone(resolved, tone, TILE_TONES[tone]);
    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={() => openGroup(group)}
        style={[
          s.instrumentCard,
          wide && s.instrumentCardWide,
          { backgroundColor: t.bg, borderColor: t.border },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${group.title}. ${group.subtitle}`}
        accessibilityHint="Opens this Profile tool"
      >
        <View style={[s.instrumentTopRow, wide && s.instrumentTopRowWide]}>
          <View style={[s.instrumentIcon, { backgroundColor: t.iconBg }]}>
            <Ionicons name={group.icon} size={19} color={t.fg} />
          </View>
          <Ionicons name="arrow-forward" size={16} color={t.fg} />
        </View>
        <View style={wide ? s.instrumentWideCopy : undefined}>
          <Text style={[s.instrumentTitle, wide && s.instrumentTitleWide]}>{group.title}</Text>
          <Text style={[s.instrumentSubtitle, wide && s.instrumentSubtitleWide]} numberOfLines={wide ? 2 : 3}>
            {group.subtitle}
          </Text>
        </View>
        <View style={[s.instrumentGraphicWrap, wide && s.instrumentGraphicWrapWide]}>
          <ProfileInstrumentGraphic kind={kind} tone={tone} />
        </View>
      </TouchableOpacity>
    );
  }

  function renderGateway(
    group: GroupRow,
    tone: TileTone,
    kind: ProfileInstrumentKind,
    kicker: string,
  ) {
    const t = resolvePremiumCardTone(resolved, tone, TILE_TONES[tone]);
    return (
      <TouchableOpacity
        activeOpacity={0.87}
        onPress={() => openGroup(group)}
        style={[s.gatewayCard, { backgroundColor: t.bg, borderColor: t.border }]}
        accessibilityRole="button"
        accessibilityLabel={`${group.title}. ${group.subtitle}`}
        accessibilityHint="Opens this Profile workspace"
      >
        <LinearGradient
          pointerEvents="none"
          colors={resolved === 'dark' ? ['rgba(255,255,255,0.045)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0.36)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
        <View style={s.gatewayCopy}>
          <Text style={[s.gatewayKicker, { color: t.fg }]}>{kicker}</Text>
          <Text style={s.gatewayTitle}>{group.title}</Text>
          <Text style={s.gatewaySubtitle} numberOfLines={2}>{group.subtitle}</Text>
          <View style={[s.gatewayAction, { backgroundColor: t.iconBg }]}>
            <Text style={[s.gatewayActionText, { color: t.fg }]}>Open</Text>
            <Ionicons name="arrow-forward" size={15} color={t.fg} />
          </View>
        </View>
        <View style={s.gatewayGraphic}>
          <ProfileInstrumentGraphic kind={kind} tone={tone} />
        </View>
      </TouchableOpacity>
    );
  }

  function renderSupportRow(group: GroupRow, isLast: boolean) {
    const destructiveReset = group.key === 'resetDemo';
    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={() => openGroup(group)}
        style={[s.supportRow, !isLast && s.supportRowDivider]}
        accessibilityRole="button"
        accessibilityLabel={`${group.title}. ${group.subtitle}`}
      >
        <View style={[s.supportIcon, destructiveReset && s.supportIconCoral]}>
          <Ionicons name={group.icon} size={20} color={destructiveReset ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.navy, 'text')} />
        </View>
        <View style={s.supportCopy}>
          <Text style={s.supportTitle}>{group.title}</Text>
          <Text style={s.supportSubtitle} numberOfLines={2}>{group.subtitle}</Text>
        </View>
        <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />
      </TouchableOpacity>
    );
  }

  function renderIdentityHero() {
    return (
      <LinearGradient
        colors={['#071C38', '#0B2347', '#06172D']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={s.heroCard}
      >
        <View pointerEvents="none" style={s.heroOrbLarge} />
        <View pointerEvents="none" style={s.heroOrbSmall} />
        <View style={s.heroTopRow}>
          <View style={s.heroKickerRow}>
            <View style={s.heroKickerIcon}>
              <Ionicons name={session.isViewAsActive ? 'eye-outline' : 'id-card-outline'} size={15} color="#D9E9FF" />
            </View>
            <Text style={s.heroKicker}>YOUR WORK IDENTITY</Text>
          </View>
          {session.isViewAsActive && (
            <View style={s.previewPill}>
              <Ionicons name="lock-closed" size={11} color="#D8D2FF" />
              <Text style={s.previewPillText}>Preview</Text>
            </View>
          )}
        </View>

        <View style={s.heroMainRow}>
          <View style={s.heroCopy}>
            <Text style={s.heroName} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.84}>{displayName}</Text>
            <Text style={s.heroRole}>{roleLabel}</Text>
            <View style={s.heroMetaRow}>
              <View style={s.heroMetaPill}>
                <Ionicons name="card-outline" size={13} color="#C7DDF8" />
                <Text style={s.heroMetaText} numberOfLines={1}>ID {employeeId}</Text>
              </View>
              {!session.isViewAsActive && (
                <View style={s.heroMetaPillSage}>
                  <View style={s.heroMetaDot} />
                  <Text style={s.heroMetaTextSage}>DutySync</Text>
                </View>
              )}
            </View>
          </View>
          <View style={[s.heroGraphicWrap, compactHero && s.heroGraphicWrapCompact]}>
            <ProfileIdentityOrbitGraphic compact={compactHero} />
          </View>
        </View>

        {session.isViewAsActive && (
          <View style={s.heroPreviewNotice}>
            <Ionicons name="information-circle-outline" size={16} color="#CFC7FF" />
            <Text style={s.heroPreviewNoticeText}>You are previewing this employee experience. Account-level changes remain protected.</Text>
          </View>
        )}

        {renderProfileTabs(true)}
      </LinearGradient>
    );
  }

  if (profileView === 'pulse' && ownerOrOperation) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.pulseHeaderWrap}>
          <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} style={s.pulseModeCard}>
            <View style={s.pulseModeCopy}>
              <Text style={s.pulseModeKicker}>OPERATIONS INTELLIGENCE</Text>
              <Text style={s.pulseModeTitle}>Operations Pulse</Text>
              <Text style={s.pulseModeSubtitle} numberOfLines={1}>{displayName} · {roleLabel}</Text>
            </View>
            <View style={s.pulseModeIcon}>
              <Ionicons name="pulse-outline" size={23} color="#9EE4BE" />
            </View>
            {renderProfileTabs(true)}
          </LinearGradient>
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
          { paddingBottom: getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true }) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.contentShell}>
          {renderIdentityHero()}

          {!showcase && normalizedRole !== 'orientee' && (
            <TimeBalanceEntryCard
              variant="profile"
              onPress={() => navigation.navigate('TimeBalance', { user })}
            />
          )}

          {!showcase && !session.isViewAsActive && <PremiumAppearanceModeSelector />}

          {mySpaceGroups.length > 0 && (
            <View style={s.sectionWrap}>
              {renderSectionHeading('person-outline', 'My Space', 'Personal identity, access and alerts')}
              <AdaptiveGrid minItemWidth={148} maxColumns={phoneTileRhythm ? 2 : 3} gap={10} testID="profile-myspace-grid">
                {mySpaceGroups.map((group, index) => {
                  const wide = singleColumnTileRhythm || (phoneTileRhythm && mySpaceGroups.length % 2 === 1 && index === mySpaceGroups.length - 1);
                  if (group.key === 'security') return <View key={group.key}>{renderInstrumentTile(group, 'sage', 'security', wide)}</View>;
                  if (group.key === 'notifications') return <View key={group.key}>{renderInstrumentTile(group, 'coral', 'notifications', wide)}</View>;
                  return <View key={group.key}>{renderInstrumentTile(group, 'blue', 'details', wide)}</View>;
                })}
              </AdaptiveGrid>
            </View>
          )}

          {workspaceGroups.length > 0 && (
            <View style={s.sectionWrap}>
              {renderSectionHeading('apps-outline', 'Workspace', 'Everyday DutySync tools for your role')}
              <AdaptiveGrid minItemWidth={148} maxColumns={phoneTileRhythm ? 2 : 3} gap={10} testID="profile-workspace-grid">
                {workspaceGroups.map((group, index) => {
                  const wide = singleColumnTileRhythm || (phoneTileRhythm && workspaceGroups.length % 2 === 1 && index === workspaceGroups.length - 1);
                  if (group.key === 'education') return <View key={group.key}>{renderInstrumentTile(group, 'lavender', 'education', wide)}</View>;
                  if (group.key === 'myTools') return <View key={group.key}>{renderInstrumentTile(group, 'teal', 'tools', wide)}</View>;
                  return <View key={group.key}>{renderInstrumentTile(group, 'blue', 'directory', wide)}</View>;
                })}
              </AdaptiveGrid>
            </View>
          )}

          {!!managementGroup && (
            <View style={s.sectionWrap}>
              {renderSectionHeading('people-outline', 'Management', 'Role-based people and workforce tools')}
              {renderGateway(managementGroup, 'blue', 'management', 'PEOPLE · SCHEDULE · PERSONNEL')}
            </View>
          )}

          {(operationGroup || adminGroups.length > 0) && (
            <View style={s.sectionWrap}>
              {renderSectionHeading('shield-checkmark-outline', 'Owner / Operation', 'Administrative tools shown only for your access')}
              {!!operationGroup && renderGateway(operationGroup, 'coral', 'operation', 'OPERATIONAL WORKSPACE')}
              {adminGroups.length > 0 && (
                <AdaptiveGrid minItemWidth={144} maxColumns={2} gap={10} testID="profile-admin-grid">
                  {adminGroups.map((group) => {
                    if (group.key === 'viewAs') return <View key={group.key}>{renderInstrumentTile(group, 'lavender', 'viewAs')}</View>;
                    if (group.key === 'owner') return <View key={group.key}>{renderInstrumentTile(group, 'amber', 'owner')}</View>;
                    return <View key={group.key}>{renderInstrumentTile(group, 'blue', 'schedule')}</View>;
                  })}
                </AdaptiveGrid>
              )}
            </View>
          )}

          {supportGroups.length > 0 && (
            <View style={s.sectionWrap}>
              {renderSectionHeading('help-circle-outline', 'Account & Support')}
              <View style={s.supportCard}>
                {supportGroups.map((group, index) => (
                  <View key={group.key}>{renderSupportRow(group, index === supportGroups.length - 1)}</View>
                ))}
              </View>
            </View>
          )}

          <TouchableOpacity
            style={s.logoutButton}
            activeOpacity={0.88}
            delayPressIn={0}
            hitSlop={TAP_HIT_SLOP}
            onPress={handleLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out of DutySync"
          >
            <Ionicons name="log-out-outline" size={20} color={appearanceColor(colors.red, 'danger')} />
            <Text style={s.logoutText}>Log out</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <Modal
        visible={releaseInfoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReleaseInfoOpen(false)}
      >
        <View style={s.releaseModalBackdrop}>
          <View style={[s.releaseModalCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={s.releaseModalHeader}>
              <View style={s.releaseModalIcon}>
                <Ionicons name="cloud-done-outline" size={22} color={appearanceColor(colors.navy, 'text')} />
              </View>
              <View style={s.releaseModalHeaderCopy}>
                <Text style={s.releaseModalTitle}>App Information</Text>
                <Text style={s.releaseModalSubtitle}>The exact DutySync release running on this device.</Text>
              </View>
              <TouchableOpacity
                onPress={() => setReleaseInfoOpen(false)}
                style={s.releaseModalClose}
                accessibilityRole="button"
                accessibilityLabel="Close App Information"
              >
                <Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} />
              </TouchableOpacity>
            </View>

            <View style={s.releaseFacts}>
              <View style={s.releaseFactRow}><Text style={s.releaseFactLabel}>App version</Text><Text style={s.releaseFactValue}>{Application.nativeApplicationVersion || 'Not available'}</Text></View>
              <View style={s.releaseFactRow}><Text style={s.releaseFactLabel}>Build</Text><Text style={s.releaseFactValue}>{Application.nativeBuildVersion || 'Not available'}</Text></View>
              <View style={s.releaseFactRow}><Text style={s.releaseFactLabel}>Update source</Text><Text style={s.releaseFactValue}>{runningUpdateSource}</Text></View>
              <View style={s.releaseFactRow}><Text style={s.releaseFactLabel}>Channel</Text><Text style={s.releaseFactValue}>{runningChannel || 'Not available'}</Text></View>
              <View style={s.releaseFactRow}><Text style={s.releaseFactLabel}>Runtime</Text><Text style={s.releaseFactValue}>{runningRuntimeVersion || 'Not available'}</Text></View>
              <View style={[s.releaseFactRow, s.releaseFactRowLast]}><Text style={s.releaseFactLabel}>Updated</Text><Text style={s.releaseFactValue}>{runningUpdateCreatedAt}</Text></View>
            </View>

            <View style={s.releaseIdBox}>
              <Text style={s.releaseIdLabel}>Current Update ID</Text>
              <Text selectable testID="profile-current-update-id" style={s.releaseIdValue}>
                {runningUpdateId || 'Not available'}
              </Text>
              <Text style={s.releaseIdHint}>Press and hold the ID to copy it.</Text>
            </View>

            {Updates.isEmergencyLaunch ? (
              <View style={s.releaseWarning}>
                <Ionicons name="warning-outline" size={17} color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.releaseWarningText}>DutySync started in recovery mode. The update shown above may be a fallback release.</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={s.releaseSupportButton}
              activeOpacity={0.86}
              onPress={() => {
                setReleaseInfoOpen(false);
                navigation.navigate('ResourceTable', { user, documentId: 'about' });
              }}
              accessibilityRole="button"
              accessibilityLabel="Open DutySync support and product details"
            >
              <Text style={s.releaseSupportButtonText}>Support & product details</Text>
              <Ionicons name="arrow-forward" size={17} color={appearanceColor(colors.navy, 'text')} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <ViewAsSheet visible={viewAsOpen} onClose={() => setViewAsOpen(false)} />
    </SafeAreaView>
  );
}

const baseScreenStyles = StyleSheet.create({
  contentShell: {
    width: '100%',
    maxWidth: 980,
    alignSelf: 'center',
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },

  heroCard: {
    borderRadius: 28,
    padding: 16,
    marginBottom: 18,
    overflow: 'hidden',
    ...shadow.soft,
  },
  heroOrbLarge: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    right: -130,
    top: -116,
    backgroundColor: 'rgba(58,93,145,0.24)',
  },
  heroOrbSmall: {
    position: 'absolute',
    width: 145,
    height: 145,
    borderRadius: 73,
    left: -78,
    bottom: -86,
    backgroundColor: 'rgba(102,81,199,0.15)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroKickerRow: {
    minWidth: 0,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  heroKickerIcon: {
    width: 29,
    height: 29,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  heroKicker: {
    color: 'rgba(255,255,255,0.70)',
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '900',
    letterSpacing: 0.75,
    flexShrink: 1,
  },
  previewPill: {
    minHeight: 29,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    backgroundColor: 'rgba(102,81,199,0.24)',
    borderWidth: 1,
    borderColor: 'rgba(207,199,255,0.20)',
  },
  previewPillText: { color: '#D8D2FF', fontSize: 10.5, fontWeight: '900' },
  heroMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  heroCopy: { flex: 1, minWidth: 0 },
  heroName: {
    color: '#FFFFFF',
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '900',
    letterSpacing: -0.65,
  },
  heroRole: {
    color: '#E6EFFB',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
    marginTop: 3,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  heroMetaPill: {
    minHeight: 30,
    maxWidth: '100%',
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  heroMetaText: { color: '#DCE9F8', fontSize: 11.5, lineHeight: 14, fontWeight: '900', flexShrink: 1 },
  heroMetaPillSage: {
    minHeight: 30,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    backgroundColor: 'rgba(60,155,115,0.16)',
  },
  heroMetaDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70D59B' },
  heroMetaTextSage: { color: '#BFF2D7', fontSize: 10.5, lineHeight: 14, fontWeight: '900' },
  heroGraphicWrap: {
    width: 176,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroGraphicWrapCompact: { width: 112 },
  heroPreviewNotice: {
    marginTop: 9,
    minHeight: 39,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: 'rgba(102,81,199,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(207,199,255,0.16)',
  },
  heroPreviewNoticeText: {
    color: '#E4E0FF',
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '800',
    flex: 1,
  },

  profileTabs: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    ...shadow.soft,
  },
  profileTabsDark: {
    minHeight: 46,
    marginTop: 11,
    borderRadius: 17,
    backgroundColor: 'rgba(5,20,42,0.34)',
    borderColor: 'rgba(255,255,255,0.12)',
    shadowOpacity: 0,
    elevation: 0,
  },
  profileTab: {
    flex: 1,
    minHeight: 44,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  profileTabActive: { backgroundColor: colors.navy },
  profileTabActiveLight: { backgroundColor: '#FFFFFF' },
  profileTabText: { color: colors.mutedText, fontSize: 13.5, fontWeight: '900' },
  profileTabTextDark: { color: '#D9E7F9' },
  profileTabTextActive: { color: colors.white },
  profileTabTextActiveLight: { color: colors.navy },

  sectionWrap: { marginBottom: 19 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 10,
  },
  sectionHeadingIcon: {
    width: 32,
    height: 32,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.82)',
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  sectionHeadingCopy: { flex: 1, minWidth: 0 },
  sectionHeadingTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900', letterSpacing: -0.3 },
  sectionHeadingSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 16, fontWeight: '700', marginTop: 1 },

  instrumentCard: {
    minHeight: 158,
    borderRadius: 23,
    borderWidth: 1,
    padding: 13,
    paddingBottom: 58,
    overflow: 'hidden',
  },
  instrumentCardWide: {
    minHeight: 126,
    paddingRight: 108,
    paddingBottom: 14,
  },
  instrumentTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  instrumentTopRowWide: { paddingRight: 0 },
  instrumentIcon: { width: 37, height: 37, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  instrumentWideCopy: { minWidth: 0 },
  instrumentTitle: {
    color: colors.text,
    fontSize: 15.5,
    lineHeight: 19,
    fontWeight: '900',
    marginTop: 10,
    flexShrink: 1,
  },
  instrumentTitleWide: { fontSize: 16.5, lineHeight: 21, marginTop: 9 },
  instrumentSubtitle: {
    color: '#687487',
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    marginTop: 4,
    flexShrink: 1,
  },
  instrumentSubtitleWide: { fontSize: 13, lineHeight: 17 },
  instrumentGraphicWrap: {
    position: 'absolute',
    right: 8,
    bottom: 4,
    width: 76,
    opacity: 0.96,
  },
  instrumentGraphicWrapWide: {
    right: 14,
    bottom: 16,
    width: 82,
  },

  gatewayCard: {
    minHeight: 150,
    borderRadius: 25,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
    marginBottom: 10,
  },
  gatewayCopy: { flex: 1, minWidth: 0 },
  gatewayKicker: { fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.55 },
  gatewayTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: -0.35, marginTop: 4 },
  gatewaySubtitle: { color: '#687487', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  gatewayAction: { alignSelf: 'flex-start', minHeight: 33, borderRadius: 999, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 },
  gatewayActionText: { fontSize: 12.5, fontWeight: '900' },
  gatewayGraphic: { width: 100, minWidth: 0, alignItems: 'center', justifyContent: 'center' },

  supportCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 13,
    ...shadow.soft,
  },
  supportRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10 },
  supportRowDivider: { borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  supportIcon: { width: 39, height: 39, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5FA' },
  supportIconCoral: { backgroundColor: colors.coralSoft },
  supportCopy: { flex: 1, minWidth: 0 },
  supportTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900' },
  supportSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },

  logoutButton: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F5D5D2',
    backgroundColor: '#FFF2EF',
    marginTop: 2,
  },
  logoutText: { color: colors.red, fontSize: 15.5, fontWeight: '900' },

  releaseModalBackdrop: { flex: 1, backgroundColor: 'rgba(5,18,38,0.52)', paddingHorizontal: 18, justifyContent: 'center' },
  releaseModalCard: { width: '100%', maxWidth: 560, alignSelf: 'center', borderRadius: 28, backgroundColor: '#FFFDFC', paddingTop: 18, paddingHorizontal: 18, ...shadow.soft },
  releaseModalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  releaseModalIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#EEF5FF', alignItems: 'center', justifyContent: 'center' },
  releaseModalHeaderCopy: { flex: 1, minWidth: 0, paddingTop: 1 },
  releaseModalTitle: { color: colors.navy, fontSize: 18, lineHeight: 22, fontWeight: '900' },
  releaseModalSubtitle: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '600', marginTop: 3 },
  releaseModalClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center' },
  releaseFacts: { marginTop: 16, borderRadius: 20, borderWidth: 1, borderColor: '#E2E7ED', backgroundColor: '#F8FAFC', overflow: 'hidden' },
  releaseFactRow: { minHeight: 48, paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E3E7EC' },
  releaseFactRowLast: { borderBottomWidth: 0 },
  releaseFactLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  releaseFactValue: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '800', textAlign: 'right' },
  releaseIdBox: { marginTop: 13, borderRadius: 20, backgroundColor: '#EEF5FF', padding: 14, borderWidth: 1, borderColor: '#D7E5F8' },
  releaseIdLabel: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  releaseIdValue: { color: colors.navy, fontSize: 12.5, lineHeight: 19, fontWeight: '800', marginTop: 7 },
  releaseIdHint: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '600', marginTop: 7 },
  releaseWarning: { marginTop: 12, borderRadius: 17, padding: 11, backgroundColor: '#FFF3EF', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  releaseWarningText: { flex: 1, color: '#8D4A42', fontSize: 11.5, lineHeight: 17, fontWeight: '700' },
  releaseSupportButton: { minHeight: 50, marginTop: 14, borderRadius: 17, backgroundColor: '#F1F4F8', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  releaseSupportButtonText: { color: colors.navy, fontSize: 13, fontWeight: '900' },

  pulseHeaderWrap: { paddingHorizontal: 18, paddingTop: 14 },
  pulseBody: { flex: 1 },
  pulseModeCard: {
    borderRadius: 24,
    padding: 14,
    overflow: 'hidden',
    marginBottom: 8,
    ...shadow.soft,
  },
  pulseModeCopy: { paddingRight: 54 },
  pulseModeKicker: { color: '#9EE4BE', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.7 },
  pulseModeTitle: { color: '#FFFFFF', fontSize: 22, lineHeight: 26, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 },
  pulseModeSubtitle: { color: 'rgba(255,255,255,0.70)', fontSize: 11.5, lineHeight: 15, fontWeight: '800', marginTop: 2 },
  pulseModeIcon: { position: 'absolute', right: 16, top: 17, width: 42, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(60,155,115,0.15)', borderWidth: 1, borderColor: 'rgba(158,228,190,0.14)' },
});
const s = baseScreenStyles;
