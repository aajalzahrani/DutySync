// App.tsx
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, InteractionManager, Linking, Platform, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import Ionicons from './app/icons/DutySyncIonicons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PremiumNavigationContainer as NavigationContainer, PremiumStatusBar as StatusBar } from './app/appearance/PremiumNavigationAppearance';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from './app/viewAs/guardedFunctions';
import { collection, doc, getDocFromServer, getDocs, limit, query, where } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import * as Application from 'expo-application';

import { colors, getRoleConfig } from './app/theme';
import { PremiumAppearanceProvider, usePremiumAppearance } from './app/appearance/PremiumAppearanceContext';
import { useScreenAppearance } from './app/appearance/premiumScreenAppearance';
import { forceUpdateSlots, onboardingSlots, tabBadgeSlots } from './app/appearance/premiumRootAppearance';
import { canUseDashboard, isManagementRole, roleKey } from './app/DutySyncUI';
import { AppAlertProvider } from './app/AppAlert';
import { hasAcceptedCurrentPolicy } from './app/policy';
import { ONBOARDING_KEY, hasCompletedOnboarding, markOnboardingComplete } from './app/onboarding';
import { DEMO_USER, isDemoUser } from './app/demoData';
import { auth, cloudFunctions, db } from './app/firebaseConfig';
import { preparePlatformAds } from './app/prepareAds';
import { canonicalEmployeeId, evaluateEffectiveEmployeeAccess } from './app/employeeAccess';
import { AppSessionProvider, useAppSession, type SessionVerificationStatus } from './app/session/AppSessionContext';
import { ensureCurrentDeviceAccountBinding, isDeviceAccountBindingConflict } from './app/security/deviceAccountBinding';
import { BiometricLockProvider } from './app/security/BiometricLockContext';
import { NotificationProvider, useNotificationCenter } from './app/notifications/NotificationProvider';
import { NotificationResponseCoordinator } from './app/notifications/NotificationResponseCoordinator';
import { setForegroundNotificationContext } from './app/notifications/foregroundNotificationPolicy';
import { UpdateManagerProvider } from './app/updates/UpdateManagerProvider';
import { startPerformancePhase } from './app/performance/performanceLogger';
import ViewAsBanner from './app/viewAs/ViewAsBanner';
import ExecutiveShowcaseBanner from './app/showcase/ExecutiveShowcaseBanner';
import ExecutiveShowcaseControlScreen from './app/showcase/ExecutiveShowcaseControlScreen';
import ProfileJourneyHero from './app/profile/ProfileJourneyChrome';
import { blockedDuringExecutiveShowcase, withExecutiveShowcaseFeature } from './app/showcase/ExecutiveShowcaseGate';
import type { ExecutiveShowcaseFeatureKey } from './app/showcase/executiveShowcaseTypes';

import LoginScreen              from './app/LoginScreen';
import ActivateAccountScreen    from './app/ActivateAccountScreen';
import PrivacyPolicyScreen      from './app/PrivacyPolicyScreen';
import ResetPasswordScreen      from './app/ResetPasswordScreen';
import ForceChangePasswordScreen from './app/ForceChangePasswordScreen';
import RequestAccessScreen      from './app/RequestAccessScreen';
import HomeScreen               from './app/HomeScreen';
import RequestsScreen           from './app/RequestsScreen';
import AlertsScreen             from './app/AlertsScreen';
import NewRequestScreenBase         from './app/NewRequestScreen';
import ProfileScreen            from './app/ProfileScreen';
import TimeBalanceScreen        from './app/TimeBalanceScreen';
import ProfileGroupDetailScreen from './app/ProfileGroupDetailScreen';
import ReportsScreenBase            from './app/ReportsScreen';
import CalendarScreenBase           from './app/CalendarScreen';
import ResourceTableScreenBase      from './app/ResourceTableScreen';
import HelpfulToolsScreenBase       from './app/HelpfulToolsScreen';
import RequestDetailsScreenBase     from './app/RequestDetailsScreen';
import EmployeeManagementScreenBase from './app/EmployeeManagementScreen';
import SwapRequestScreenBase        from './app/SwapRequestScreen';
import SwapInboxScreenBase          from './app/SwapInboxScreen';
import SwapApprovalsScreenBase      from './app/SwapApprovalsScreen';
import RequestSettingsScreenBase    from './app/RequestSettingsScreen';
import IdealSettingsScreenBase      from './app/IdealSettingsScreen';
import LoadStatsScreenBase          from './app/LoadStatsScreen';
import OperationsDashboardScreenBase from './app/OperationsDashboardScreen';
import BookingsScreenBase           from './app/BookingsScreen';
import OwnerPasswordResetScreenBase from './app/OwnerPasswordResetScreen';
import AccessRequestsScreenBase     from './app/AccessRequestsScreen';
import OperationsPortalScreenBase   from './app/OperationsPortalScreen';
import EventsScreenBase             from './app/EventsScreen';
import IosEventDetailsScreenBase    from './app/events/components/IosEventDetailsScreen';
import PersonnelFileScreenBase      from './app/PersonnelFileScreen';
import StaffScheduleLookupScreenBase from './app/StaffScheduleLookupScreen';
import StaffPersonnelFileLookupScreenBase from './app/StaffPersonnelFileLookupScreen';
import StaffDirectoryScreenBase from './app/StaffDirectoryScreen';
import OrienteeDirectoryScreenBase from './app/OrienteeDirectoryScreen';
import RespiratoryEquipmentScreenBase from './app/RespiratoryEquipmentScreen';
import RespiratoryEquipmentAdminScreenBase from './app/RespiratoryEquipmentAdminScreen';
import MobileSchedulingUnavailableScreen from './app/MobileSchedulingUnavailableScreen';
import EducationalActivitiesScreenBase from './app/EducationalActivitiesScreen';
import EducationalActivityDetailsScreenBase from './app/EducationalActivityDetailsScreen';
import EducationalActivityManagementScreenBase from './app/EducationalActivityManagementScreen';
import EducationalActivityEditorScreenBase from './app/EducationalActivityEditorScreen';
import EducationalActivityManagementDetailsScreenBase from './app/EducationalActivityManagementDetailsScreen';
import EducationalActivityQrScannerScreenBase from './app/EducationalActivityQrScannerScreen';
import EducationalActivityQrDisplayScreenBase from './app/EducationalActivityQrDisplayScreen';
import TraineeAttendanceScreen from './app/TraineeAttendanceScreen';
import PreceptorChangeRequestScreen from './app/PreceptorChangeRequestScreen';
import TraineeAttendanceQrDisplayScreen from './app/TraineeAttendanceQrDisplayScreen';
import TraineeAttendanceQrScannerScreen from './app/TraineeAttendanceQrScannerScreen';
import EducatorHubScreen from './app/EducatorHubScreen';
import EducatorTraineeProfileScreen from './app/EducatorTraineeProfileScreen';
import EducatorSpotCheckScreen from './app/EducatorSpotCheckScreen';
import EducatorSpotCheckDetailsScreen from './app/EducatorSpotCheckDetailsScreen';
import EducatorEvaluationCenterScreen from './app/EducatorEvaluationCenterScreen';
import EducatorSummativeScreen from './app/EducatorSummativeScreen';
import EducatorEvaluationDetailsScreen from './app/EducatorEvaluationDetailsScreen';
import EducatorTrainingDashboardScreen from './app/EducatorTrainingDashboardScreen';
import MyEvaluationsScreen from './app/MyEvaluationsScreen';
import MyEvaluationDetailsScreen from './app/MyEvaluationDetailsScreen';
import DailyClinicalProgressScreen from './app/dailyClinicalProgress/DailyClinicalProgressScreen';
import { APP_HOME_FALLBACK, buildRootStackGestureOptions, goBackOrFallback, useAndroidAppBackCoordinator } from './app/navigation/navigationBackPolicy';
import { DemoModeProvider } from './app/demo/DemoModeContext';
import PortalNotFoundScreen from './app/portal/PortalNotFoundScreen';
import { portalLinking } from './app/portal/portalLinking';
import AppControlScreenBase from './app/appControl/AppControlScreen';
import { AppControlRuntimeProvider } from './app/appControl/AppControlRuntimeProvider';
import { getFloatingTabBarLayout } from './app/layout/responsiveLayout';

const Stack = createStackNavigator();
const Tab   = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef<any>();

function ViewAsNavigationCoordinator() {
  const session = useAppSession();
  const previousKey = React.useRef(session.viewAsKey);

  React.useLayoutEffect(() => {
    const before = previousKey.current;
    const after = session.viewAsKey;
    if (session.isViewAsActive && ['blocked', 'signed_out'].includes(session.verificationStatus)) {
      if (navigationRef.isReady()) {
        navigationRef.resetRoot({ index: 0, routes: [{ name: 'Login' }] });
        previousKey.current = after;
      }
      return;
    }
    if (before === after) return;
    // Do not interfere with Login, Policy, forced updates, or Showcase transitions.
    if (!before.startsWith('view-as:') && !after.startsWith('view-as:')) {
      previousKey.current = after;
      return;
    }
    if (!session.currentUser) {
      if (navigationRef.isReady()) {
        navigationRef.resetRoot({ index: 0, routes: [{ name: 'Login' }] });
        previousKey.current = after;
      }
      return;
    }
    // Keep the transition pending until a verified session and the ROOT
    // navigator are ready. A failed/early attempt must never be marked done.
    if (session.verificationStatus !== 'verified' || !navigationRef.isReady()) return;
    // A ref.reset() can target the currently focused nested tab; resetRoot()
    // explicitly replaces the root Stack and mounts the chosen employee Home.
    navigationRef.resetRoot({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] });
    previousKey.current = after;
  }, [session.viewAsKey, session.currentUser, session.verificationStatus]);

  return null;
}

function PolicyScreenWrapper({ navigation, route }: any) {
  const user = route?.params?.user;
  const requireAccept = route?.params?.requireAccept ?? true;
  return <PrivacyPolicyScreen user={user} requireAccept={requireAccept} onAccept={async (acceptedUser: any) => {
    const nextUser = acceptedUser || user;
    if (Platform.OS === 'web' && isManagementRole(nextUser?.role)) {
      navigation.replace('OperationsPortal', { module: 'dashboard' });
      return;
    }
    navigation.replace('MainTabs', { user: nextUser, screen: 'HomeTab' });
  }} />;
}

function ProfileGroupDetailWrapper({ navigation, ...props }: any) {
  const safeNavigation = React.useMemo(
    () => Object.assign(Object.create(navigation), {
      goBack: () => goBackOrFallback(navigation, APP_HOME_FALLBACK),
    }),
    [navigation],
  );
  return <ProfileGroupDetailScreen {...props} navigation={safeNavigation} />;
}

const NewRequestScreen = withExecutiveShowcaseFeature(NewRequestScreenBase, 'requests', 'Requests');
const RequestDetailsScreen = withExecutiveShowcaseFeature(RequestDetailsScreenBase, 'requests', 'Requests');
const SwapRequestScreen = withExecutiveShowcaseFeature(SwapRequestScreenBase, 'shiftSwap', 'Shift Swap');
const SwapInboxScreen = withExecutiveShowcaseFeature(SwapInboxScreenBase, 'shiftSwap', 'Shift Swap');
const SwapApprovalsScreen = withExecutiveShowcaseFeature(SwapApprovalsScreenBase, 'shiftSwap', 'Shift Swap');
const BookingsScreen = withExecutiveShowcaseFeature(BookingsScreenBase, 'bookings', 'Bookings');
const EventsScreen = withExecutiveShowcaseFeature(EventsScreenBase, 'events', 'Shift Events');
const IosEventDetailsScreen = withExecutiveShowcaseFeature(IosEventDetailsScreenBase, 'events', 'Shift Events');
const OperationsDashboardScreen = withExecutiveShowcaseFeature(OperationsDashboardScreenBase, 'dashboard', 'Dashboard');
const CalendarScreen = withExecutiveShowcaseFeature(CalendarScreenBase, 'schedule', 'Schedule');
const EducationalActivitiesScreen = withExecutiveShowcaseFeature(EducationalActivitiesScreenBase, 'education', 'Educational Activities');
const EducationalActivityDetailsScreen = withExecutiveShowcaseFeature(EducationalActivityDetailsScreenBase, 'education', 'Educational Activities');
const EducationalActivityManagementScreen = withExecutiveShowcaseFeature(EducationalActivityManagementScreenBase, 'education', 'Educational Activities');
const EducationalActivityEditorScreen = withExecutiveShowcaseFeature(EducationalActivityEditorScreenBase, 'education', 'Educational Activities');
const EducationalActivityManagementDetailsScreen = withExecutiveShowcaseFeature(EducationalActivityManagementDetailsScreenBase, 'education', 'Educational Activities');
const EducationalActivityQrScannerScreen = withExecutiveShowcaseFeature(EducationalActivityQrScannerScreenBase, 'education', 'Educational Activities');
const EducationalActivityQrDisplayScreen = withExecutiveShowcaseFeature(EducationalActivityQrDisplayScreenBase, 'education', 'Educational Activities');

const EmployeeManagementScreen = blockedDuringExecutiveShowcase(EmployeeManagementScreenBase, 'Employee Management');
const RequestSettingsScreen = blockedDuringExecutiveShowcase(RequestSettingsScreenBase, 'Request Settings');
const IdealSettingsScreen = blockedDuringExecutiveShowcase(IdealSettingsScreenBase, 'Coverage Settings');
const LoadStatsScreen = blockedDuringExecutiveShowcase(LoadStatsScreenBase, 'Load Status');
const OwnerPasswordResetScreen = blockedDuringExecutiveShowcase(OwnerPasswordResetScreenBase, 'Reset Employee Password');
const AccessRequestsScreen = blockedDuringExecutiveShowcase(AccessRequestsScreenBase, 'Access Requests');
const AppControlScreen = blockedDuringExecutiveShowcase(AppControlScreenBase, 'App Control');
const OperationsPortalScreen = blockedDuringExecutiveShowcase(OperationsPortalScreenBase, 'Operations Portal');
const ReportsScreen = blockedDuringExecutiveShowcase(ReportsScreenBase, 'Reports');
const ResourceTableScreen = blockedDuringExecutiveShowcase(ResourceTableScreenBase, 'Communication Directory');
const HelpfulToolsScreen = blockedDuringExecutiveShowcase(HelpfulToolsScreenBase, 'Helpful Tools');
const StaffDirectoryScreen = blockedDuringExecutiveShowcase(StaffDirectoryScreenBase, 'Staff Directory');
const PersonnelFileScreen = blockedDuringExecutiveShowcase(PersonnelFileScreenBase, 'Personnel File');
const StaffScheduleLookupScreen = blockedDuringExecutiveShowcase(StaffScheduleLookupScreenBase, 'Staff Schedule Lookup');
const StaffPersonnelFileLookupScreen = blockedDuringExecutiveShowcase(StaffPersonnelFileLookupScreenBase, 'Staff Personnel File Lookup');
const OrienteeDirectoryScreen = blockedDuringExecutiveShowcase(OrienteeDirectoryScreenBase, 'Orientee Directory');
const RespiratoryEquipmentScreen = blockedDuringExecutiveShowcase(RespiratoryEquipmentScreenBase, 'Respiratory Equipment');
const RespiratoryEquipmentAdminScreen = blockedDuringExecutiveShowcase(RespiratoryEquipmentAdminScreenBase, 'Respiratory Equipment Admin');

function MainTabs({ route, navigation }: any) {
  const {palette,resolved}=usePremiumAppearance();
  const badge=useScreenAppearance(baseBadge,tabBadgeSlots);
  const session = useAppSession();
  useAndroidAppBackCoordinator(navigationRef);
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const role = user?.role || 'employee';
  const normalizedRole = roleKey(role);
  const demo = isDemoUser(user);
  const showcase = session.isShowcaseActive;
  const showcaseFeatures = session.showcaseConfig?.features;
  const featureEnabled = (feature: ExecutiveShowcaseFeatureKey) => !showcase || showcaseFeatures?.[feature] === true;
  const roleCfg = getRoleConfig(role);
  const orientee = normalizedRole === 'orientee';
  const sessionVerified = demo || session.verificationStatus === 'verified';
  const dashboardAccess = sessionVerified && !orientee && canUseDashboard(role);
  const bookingsAccess = !orientee && ['owner', 'operation', 'line_manager', 'supervisor', 'employee'].includes(normalizedRole);
  const eventsAccess = !orientee && ['owner', 'operation', 'line_manager', 'supervisor'].includes(normalizedRole);
  const { unreadCount } = useNotificationCenter();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const tabLayout = getFloatingTabBarLayout({ bottomInset: insets.bottom, viewportWidth });

  useEffect(() => {
    let mounted = true;

    async function cleanLegacySyncAlerts() {
      const realUser = session.currentUser;
      if (session.isViewAsActive || session.isShowcaseActive || !realUser?.employeeId || isDemoUser(realUser) || session.canonicalRole !== 'owner') return;

      const cleanupKey = `dutysync:legacy-sync-alerts-cleaned:v1:${realUser.employeeId}`;
      const alreadyCleaned = await AsyncStorage.getItem(cleanupKey).catch(() => null);
      if (!mounted || alreadyCleaned === 'done') return;

      try {
        const callable = httpsCallable(cloudFunctions, 'clearScheduleSyncFailureAlerts');
        await callable({ limit: 500 });
        await AsyncStorage.setItem(cleanupKey, 'done');
      } catch (error) {
        console.log('Legacy sync alert cleanup error:', error);
      }
    }

    // R5.1: Owner-only historical alert cleanup must not contend with
    // authenticated startup or the Home screen's first interactive frame.
    const deferredCleanup = InteractionManager.runAfterInteractions(() => {
      if (mounted) void cleanLegacySyncAlerts();
    });

    return () => {
      mounted = false;
      deferredCleanup.cancel();
    };
  }, [session.canonicalRole, session.currentUser?.employeeId, session.isShowcaseActive, session.isViewAsActive]);

  const tabs = [
    { name: 'HomeTab', label: 'Home', component: HomeScreen, icon: ['home-outline', 'home'] },
    ...(!orientee && featureEnabled('requests') ? [{ name: 'RequestsTab', label: 'Requests', component: RequestsScreen, icon: ['document-text-outline', 'document-text'] }] : []),
    ...(bookingsAccess && featureEnabled('bookings') ? [{ name: 'BookingsTab', label: 'Bookings', component: BookingsScreen, icon: ['ticket-outline', 'ticket'] }] : []),
    ...(eventsAccess && featureEnabled('events') ? [{ name: 'EventsTab', label: 'Events', component: EventsScreen, icon: ['calendar-number-outline', 'calendar-number'] }] : []),
    ...(dashboardAccess && featureEnabled('dashboard') ? [{ name: 'DashboardTab', label: 'Dashboard', component: OperationsDashboardScreen, icon: ['grid-outline', 'grid'] }] : []),
    { name: 'Profile', label: 'Profile', component: ProfileScreen, icon: ['person-outline', 'person'] },
  ];

  return (
    <View style={{ flex: 1 }}>
    {session.verificationStatus === 'stale_offline' && (
      <View style={[badge.offlineBanner, { paddingTop: Math.max(insets.top, 0) + 9 }]}>
        <Text style={badge.offlineText}>Limited offline mode. Management actions are unavailable until your session is verified.</Text>
      </View>
    )}
    <Tab.Navigator
      key={session.viewAsKey}
      initialRouteName="HomeTab"
      backBehavior="history"
      screenOptions={({ route: r }) => ({
        headerShown: false,
        tabBarStyle: {
          position: 'absolute',
          left: tabLayout.horizontalInset,
          right: tabLayout.horizontalInset,
          bottom: tabLayout.bottom,
          height: tabLayout.height,
          paddingTop: tabLayout.paddingTop,
          paddingBottom: tabLayout.paddingBottom,
          borderRadius: 30,
          backgroundColor: resolved==='dark'?palette.surface:'rgba(255,255,255,0.97)',
          borderTopWidth: 0,
          borderWidth: 1,
          borderColor: resolved==='dark'?palette.controlBorder:colors.lightBorder || colors.border,
          elevation: 12,
          shadowColor: '#061B35',
          shadowOffset: { width: 0, height: 16 },
          shadowOpacity: 0.16,
          shadowRadius: 22,
        },
        tabBarActiveTintColor: resolved==='dark'?palette.accent:colors.coral || colors.accent,
        tabBarInactiveTintColor: resolved==='dark'?palette.secondary:colors.mutedText || colors.subtle,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '900', letterSpacing: 0 },
        tabBarIcon: ({ color, focused }) => {
          const tab = tabs.find((t) => t.name === r.name);
          const iconName: any = focused ? tab?.icon[1] : tab?.icon[0];
          return (
            <View style={{ alignItems: 'center' }}>
              <Ionicons name={iconName || 'ellipse-outline'} size={focused ? 23 : 21} color={focused ? (colors.coral || colors.accent) : color} />
              {r.name === 'HomeTab' && unreadCount > 0 && (
                <View style={badge.wrap}><Text style={badge.text}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View>
              )}
            </View>
          );
        },
      })}
    >
      {tabs.map((tab) => (
        <Tab.Screen
          key={tab.name}
          name={tab.name}
          component={tab.component}
          initialParams={{ user, roleCfg }}
          options={{
            tabBarLabel: ({ color }: { color: string }) => (
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
                maxFontSizeMultiplier={1.15}
                style={[badge.tabLabel, { color }]}
              >
                {tab.label}
              </Text>
            ),
          }}
        />
      ))}
    </Tab.Navigator>
    </View>
  );
}


/** A render failure in a selected employee's Home must never leave the Owner
 * stranded on an empty screen. No identity, permissions, or production writes
 * are changed by this visual recovery surface. */
class ViewAsPreviewRenderBoundary extends React.Component<
  { onExit: () => void; children: React.ReactNode }, { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error) {
    // Deliberately log only the failure class: no name, identifier or stack.
    console.warn('VIEW_AS_PREVIEW_RENDER_FAILED', error instanceof TypeError ? 'TYPE' : 'RENDER');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <SafeAreaView style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: colors.cream }}>
        <Text style={{ fontSize: 21, fontWeight: '800', color: colors.navy }}>Employee preview could not open</Text>
        <Text style={{ marginTop: 12, fontSize: 14, lineHeight: 21, color: colors.mutedText }}>
          The preview could not be displayed. No changes were made to the selected employee.
        </Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Exit unavailable View As preview"
          onPress={this.props.onExit}
          style={{ marginTop: 22, backgroundColor: colors.navy, borderRadius: 14, alignItems: 'center', padding: 16 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#fff' }}>Exit View As</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }
}

function MainTabsPreviewGuard(props: any) {
  const session = useAppSession();
  if (!session.isViewAsActive) return <MainTabs {...props} />;
  return (
    <ViewAsPreviewRenderBoundary key={session.viewAsKey} onExit={session.exitViewAs}>
      <MainTabs {...props} />
    </ViewAsPreviewRenderBoundary>
  );
}

function getPostLoginRoute(user: any) {
  if (Platform.OS === 'web' && isManagementRole(user?.role)) {
    return { name: 'OperationsPortal', params: { module: 'dashboard' } };
  }
  return { name: 'MainTabs', params: { user, screen: 'HomeTab' } };
}

function OnboardingScreen({ navigation, route }: any) {
  const onboarding=useScreenAppearance(baseOnboarding,onboardingSlots);
  const session = useAppSession();
  const user = route?.params?.user;
  const [page, setPage] = useState(0);
  const slides = [
    { icon: 'calendar-outline', title: 'Your schedule, instantly', text: 'Open DutySync and see today, next duty, off days, and the monthly calendar from saved schedule data.', kind: 'details', tone: 'blue' },
    { icon: 'sparkles-outline', title: 'Smart shift swaps', text: 'Find safer matches, reduce repeated alerts, and track every step from one swap center.', kind: 'tools', tone: 'teal' },
    { icon: 'notifications-outline', title: 'Alerts with actions', text: 'Important updates stay readable, with the right action available based on your role.', kind: 'notifications', tone: 'coral' },
    { icon: 'cloud-offline-outline', title: 'Fast and light', text: 'The app shows cached data first, then refreshes only the limited records it needs.', kind: 'security', tone: 'sage' },
  ] as const;
  const current = slides[page];
  const canReturn = !!user && navigation.canGoBack?.() === true;

  async function finish() {
    await markOnboardingComplete();
    if (user) {
      const next = getPostLoginRoute(user);
      navigation.replace(next.name, next.params);
      return;
    }
    navigation.replace('Login');
  }

  async function exploreDemo() {
    await session.setSessionUser(DEMO_USER, 'verified');
    await markOnboardingComplete();
    navigation.replace('MainTabs', { user: DEMO_USER, screen: 'HomeTab' });
  }

  function next() {
    if (page >= slides.length - 1) finish();
    else setPage((prev) => prev + 1);
  }

  return (
    <SafeAreaView style={onboarding.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={onboarding.scroll} showsVerticalScrollIndicator={false}>
      <ProfileJourneyHero
        title={current.title}
        subtitle={current.text}
        eyebrow="DUTYSYNC APP TOUR"
        kind={current.kind}
        tone={current.tone}
        onBack={canReturn ? () => goBackOrFallback(navigation, APP_HOME_FALLBACK) : undefined}
        rightAccessory={(
          <TouchableOpacity onPress={finish} style={onboarding.heroSkipBtn} accessibilityRole="button" accessibilityLabel="Skip app tour">
            <Text style={onboarding.heroSkipText}>Skip</Text>
          </TouchableOpacity>
        )}
      />

      <View style={onboarding.stage}>
        <View style={onboarding.stageSignal}>
          <View style={onboarding.stageIcon}>
            <Ionicons name={current.icon as any} size={22} color={colors.coral} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={onboarding.stageLabel}>STEP {page + 1} OF {slides.length}</Text>
            <Text style={onboarding.stageCopy}>A quick guided look at the parts of DutySync you will use most.</Text>
          </View>
        </View>
        <View style={onboarding.dots}>
          {slides.map((_, index) => <View key={index} style={[onboarding.dot, page === index && onboarding.dotActive]} />)}
        </View>
      </View>

      <View style={onboarding.bottomActions}>
        {!isDemoUser(user) && (
          <TouchableOpacity style={onboarding.demoButton} onPress={exploreDemo} activeOpacity={0.86}>
            <Ionicons name="sparkles-outline" size={18} color={colors.navy} />
            <Text style={onboarding.demoButtonText}>Explore Demo</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={onboarding.button} onPress={next} activeOpacity={0.86}>
          <Text style={onboarding.buttonText}>{page >= slides.length - 1 ? 'Get Started' : 'Next'}</Text>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </TouchableOpacity>
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function OnboardingRow({ icon, title, text }: any) {
  const onboarding=useScreenAppearance(baseOnboarding,onboardingSlots);
  return (
    <View style={onboarding.row}>
      <View style={onboarding.rowIcon}><Ionicons name={icon} size={20} color={colors.coral} /></View>
      <View style={{ flex: 1 }}>
        <Text style={onboarding.rowTitle}>{title}</Text>
        <Text style={onboarding.rowText}>{text}</Text>
      </View>
    </View>
  );
}


type ForceUpdateState = {
  required: boolean;
  message: string;
  storeUrl: string;
  latestVersionName: string;
  minimumBuild: number;
  currentBuild: number;
};

function getCurrentBuildNumber() {
  const raw = Platform.OS === 'ios'
    ? (Application.nativeBuildVersion || Application.nativeApplicationVersion || '0')
    : (Application.nativeBuildVersion || '0');
  const parsed = Number(String(raw).replace(/[^0-9.]/g, '').split('.')[0] || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeStoreUrl(value: any) {
  return typeof value === 'string' ? value.trim() : '';
}

async function loadForceUpdateState() {
  if (Platform.OS === 'web') return null;
  const snap = await getDocFromServer(doc(db, 'settings', 'appVersionControl'));
  if (!snap.exists()) return null;

  const data: any = snap.data() || {};
  if (data.managedByAppControl === true) return null;
  if (data.forceUpdate !== true) return null;

  const currentBuild = getCurrentBuildNumber();
  const minimumBuild = Platform.OS === 'ios'
    ? Number(data.minimumIosBuildNumber || 0)
    : Number(data.minimumAndroidVersionCode || 0);

  if (!Number.isFinite(minimumBuild) || minimumBuild <= 0 || currentBuild >= minimumBuild) {
    return null;
  }

  const storeUrl = Platform.OS === 'ios'
    ? normalizeStoreUrl(data.iosStoreUrl)
    : normalizeStoreUrl(data.androidStoreUrl);

  return {
    required: true,
    message: typeof data.message === 'string' && data.message.trim()
      ? data.message.trim()
      : 'A new version of DutySync is required to continue.',
    storeUrl,
    latestVersionName: typeof data.latestVersionName === 'string' ? data.latestVersionName : '',
    minimumBuild,
    currentBuild,
  } as ForceUpdateState;
}


function isExplicitInactiveEmployee(user: any) {
  return !evaluateEffectiveEmployeeAccess(user).allowed;
}

async function getEmployeeByAuthenticatedUid(authUid: string) {
  const uid = String(authUid || '').trim();
  if (!uid) throw new Error('Authenticated Firebase session is not ready.');
  const snap = await getDocs(query(collection(db, 'employees'), where('authUid', '==', uid), limit(2)));
  if (snap.size !== 1) return null;
  const employeeDoc = snap.docs[0];
  return { id: employeeDoc.id, ...employeeDoc.data() } as any;
}

async function findLatestCachedEmployee(cachedUser: any) {
  const authenticatedUid = String(auth.currentUser?.uid || '').trim();
  if (!authenticatedUid) throw new Error('Authenticated Firebase session is not ready.');
  const cachedAuthUid = String(cachedUser?.authUid || '').trim();
  if (cachedAuthUid && cachedAuthUid !== authenticatedUid) return null;
  return await getEmployeeByAuthenticatedUid(authenticatedUid);
}

async function revalidateCachedUser(cachedUser: any) {
  if (!cachedUser) return { user: null, revoked: false };
  if (isDemoUser(cachedUser)) return { user: cachedUser, revoked: false };

  const latestUser = await findLatestCachedEmployee(cachedUser);
  if (!latestUser || isExplicitInactiveEmployee(latestUser)) {
    return { user: null, revoked: true };
  }
  let canonicalId = '';
  try {
    canonicalId = canonicalEmployeeId(latestUser?.employeeId || latestUser?.employeeIdNormalized || latestUser?.id);
  } catch {
    return { user: null, revoked: true };
  }

  await ensureCurrentDeviceAccountBinding({ force: true });

  return {
    user: {
      ...cachedUser,
      ...latestUser,
      employeeId: canonicalId,
      employeeIdNormalized: canonicalId,
      staffProfile: {
        ...(cachedUser?.staffProfile || {}),
        ...(latestUser?.staffProfile || {}),
      },
    },
    revoked: false,
  };
}

function ForceUpdateScreen({ state, onRetry }: { state: ForceUpdateState; onRetry: () => void }) {
  const forceUpdate=useScreenAppearance(baseForceUpdate,forceUpdateSlots);
  async function openStore() {
    if (!state.storeUrl) return;
    try {
      await Linking.openURL(state.storeUrl);
    } catch (error) {
      console.log('Open store update link error:', error);
    }
  }

  return (
    <View style={forceUpdate.screen}>
      <View style={forceUpdate.card}>
        <View style={forceUpdate.iconWrap}>
          <Ionicons name="cloud-download-outline" size={42} color={colors.coral} />
        </View>
        <Text style={forceUpdate.kicker}>DutySync</Text>
        <Text style={forceUpdate.title}>Update Required</Text>
        <Text style={forceUpdate.message}>{state.message}</Text>
        {!!state.latestVersionName && (
          <Text style={forceUpdate.meta}>Latest version: {state.latestVersionName}</Text>
        )}
        <TouchableOpacity style={forceUpdate.primaryButton} onPress={openStore} activeOpacity={0.86}>
          <Text style={forceUpdate.primaryButtonText}>Update Now</Text>
          <Ionicons name="open-outline" size={18} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity style={forceUpdate.secondaryButton} onPress={onRetry} activeOpacity={0.86}>
          <Text style={forceUpdate.secondaryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function DutySyncApp() {
  const {palette,resolved}=usePremiumAppearance();
  const [initialUser, setInitialUser] = useState<any>(null);
  const [initialSessionStatus, setInitialSessionStatus] = useState<SessionVerificationStatus>('signed_out');
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);
  const [booting, setBooting] = useState(true);
  const [forceUpdateState, setForceUpdateState] = useState<ForceUpdateState | null>(null);

  useEffect(() => {
    let mounted = true;

    async function boot() {
      const bootPerformance = startPerformancePhase('app', 'startup');
      try {
        const [stored, onboarded] = await Promise.all([
          AsyncStorage.getItem('currentUser'),
          AsyncStorage.getItem(ONBOARDING_KEY),
        ]);

        if (!mounted) return;
        setHasSeenOnboarding(onboarded === 'done');

        let parsedUser: any = null;
        if (stored) {
          try {
            parsedUser = JSON.parse(stored);
          } catch {
            parsedUser = null;
            await AsyncStorage.removeItem('currentUser').catch(() => null);
          }
        }

        const forceUpdatePromise = parsedUser && !isDemoUser(parsedUser)
          ? (async () => {
              const forceUpdatePerformance = startPerformancePhase('app', 'force-update-check');
              try {
                const updateState = await loadForceUpdateState();
                forceUpdatePerformance.success({ required: updateState?.required === true });
                return updateState;
              } catch (error) {
                forceUpdatePerformance.failure(error);
                console.log('Force update check error:', error);
                return null;
              }
            })()
          : Promise.resolve(null);

        if (parsedUser) {
          if (isDemoUser(parsedUser)) {
            await AsyncStorage.removeItem('currentUser').catch(() => null);
            parsedUser = null;
            setInitialUser(null);
            setInitialSessionStatus('signed_out');
          } else {
            const revalidationPerformance = startPerformancePhase('app', 'cached-user-revalidation');
            try {
              const { user: refreshedUser, revoked } = await revalidateCachedUser(parsedUser);
              revalidationPerformance.success({ revoked });
              if (!mounted) return;

              if (revoked || !refreshedUser) {
                await AsyncStorage.removeItem('currentUser').catch(() => null);
                setInitialUser(null);
                setInitialSessionStatus('signed_out');
              } else {
                parsedUser = refreshedUser;
                await AsyncStorage.setItem('currentUser', JSON.stringify(refreshedUser));
                setInitialUser(refreshedUser);
                setInitialSessionStatus('verified');
              }
            } catch (error) {
              revalidationPerformance.failure(error);
              console.log('Cached user revalidation warning:', error);
              if (isDeviceAccountBindingConflict(error)) {
                await signOut(auth).catch(() => null);
                await AsyncStorage.removeItem('currentUser').catch(() => null);
                if (mounted) {
                  setInitialUser(null);
                  setInitialSessionStatus('signed_out');
                }
              } else if (mounted) {
                setInitialUser(parsedUser);
                setInitialSessionStatus('stale_offline');
              }
            }
          }
        } else {
          setInitialUser(null);
          setInitialSessionStatus('signed_out');
        }

        const updateState = await forceUpdatePromise;
        if (mounted && updateState?.required) {
          setForceUpdateState(updateState);
        }
        bootPerformance.success();
      } catch (error) {
        bootPerformance.failure(error);
        console.log('App startup error:', error);
      } finally {
        if (mounted) setBooting(false);
      }
    }

    void boot();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    async function prepareAds() {
      if (!mounted) return;

      try {
        if (!mounted) return;
        await preparePlatformAds();
      } catch (error) {
        console.log('preparePlatformAds error:', error);
      }
    }

    void prepareAds();

    return () => {
      mounted = false;
    };
  }, []);

  if (booting) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: resolved==='dark'?palette.background:colors.cream }}>
        <ActivityIndicator color={colors.coral} />
      </View>
    );
  }
  async function retryForceUpdateCheck() {
    setBooting(true);
    try {
      const updateState = await loadForceUpdateState();
      setForceUpdateState(updateState?.required ? updateState : null);
    } catch (error) {
      console.log('Force update retry error:', error);
    } finally {
      setBooting(false);
    }
  }

  if (forceUpdateState?.required) {
    return <ForceUpdateScreen state={forceUpdateState} onRetry={retryForceUpdateCheck} />;
  }

  const initialNeedsPassword = initialUser?.mustChangePassword === true;
  const initialNeedsPolicy = initialUser && !initialNeedsPassword && !isDemoUser(initialUser) && !hasAcceptedCurrentPolicy(initialUser);
  const initialNeedsOnboarding = !initialUser && !hasSeenOnboarding;
  const initialDestination = initialUser && !initialNeedsPassword && !initialNeedsPolicy ? getPostLoginRoute(initialUser) : null;
  const initialRouteName = initialUser
    ? (initialNeedsPassword ? "ForceChangePassword" : initialNeedsPolicy ? "PolicyScreen" : initialDestination?.name || "MainTabs")
    : (initialNeedsOnboarding ? "Onboarding" : "Login");

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
    <AppSessionProvider initialUser={initialUser} initialStatus={initialSessionStatus}>
    <BiometricLockProvider
      onSignedOut={() => {
        if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
      }}
    >
    <AppControlRuntimeProvider>
    <DemoModeProvider>
    <NotificationProvider>
    <AppAlertProvider>
    <NavigationContainer
      ref={navigationRef}
      linking={Platform.OS === 'web' ? portalLinking : undefined}
      onReady={() => {
        const route = navigationRef.getCurrentRoute();
        setForegroundNotificationContext(route?.name || '', route?.params as any);
      }}
      onStateChange={() => {
        const route = navigationRef.getCurrentRoute();
        setForegroundNotificationContext(route?.name || '', route?.params as any);
      }}
    >
      <ViewAsNavigationCoordinator />
      <NotificationResponseCoordinator navigationRef={navigationRef} />
      <Stack.Navigator
        initialRouteName={initialRouteName}
        screenOptions={({ route }) => ({
          headerShown: false,
          cardStyle: { backgroundColor: resolved==='dark'?palette.background:colors.cream },
          ...buildRootStackGestureOptions(route.name, route.params as Record<string, unknown> | undefined),
        })}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />

        <Stack.Screen name="MainTabs" component={MainTabsPreviewGuard} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
        <Stack.Screen name="AppControl" component={AppControlScreen} />
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Calendar" component={CalendarScreen} />
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailWrapper} />
        <Stack.Screen name="TimeBalance" component={TimeBalanceScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Events" component={EventsScreen} />
        <Stack.Screen name="IosEventDetails" component={IosEventDetailsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
        <Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />
        <Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />
        <Stack.Screen name="EducationalActivities" component={EducationalActivitiesScreen} />
        <Stack.Screen name="EducationalActivityDetails" component={EducationalActivityDetailsScreen} />
        <Stack.Screen name="EducationalActivityManagement" component={EducationalActivityManagementScreen} />
        <Stack.Screen name="EducationalActivityEditor" component={EducationalActivityEditorScreen} />
        <Stack.Screen name="EducationalActivityManagementDetails" component={EducationalActivityManagementDetailsScreen} />
        <Stack.Screen name="EducationalActivityQrScanner" component={EducationalActivityQrScannerScreen} />
        <Stack.Screen name="EducationalActivityQrDisplay" component={EducationalActivityQrDisplayScreen} />
        <Stack.Screen name="TraineeAttendance" component={TraineeAttendanceScreen} />
        <Stack.Screen name="PreceptorChangeRequest" component={PreceptorChangeRequestScreen} />
        <Stack.Screen name="TraineeAttendanceQrDisplay" component={TraineeAttendanceQrDisplayScreen} />
        <Stack.Screen name="TraineeAttendanceQrScanner" component={TraineeAttendanceQrScannerScreen} />
        <Stack.Screen name="EducatorHub" component={EducatorHubScreen} />
        <Stack.Screen name="EducatorAttendanceControl" component={EducatorHubScreen} />
        <Stack.Screen name="EducatorTraineeEvents" component={EducatorHubScreen} />
        <Stack.Screen name="EducatorSpotCheckCenter" component={EducatorHubScreen} />
        <Stack.Screen name="EducatorTraineeProfile" component={EducatorTraineeProfileScreen} />
        <Stack.Screen name="EducatorSpotCheck" component={EducatorSpotCheckScreen} />
        <Stack.Screen name="EducatorSpotCheckDetails" component={EducatorSpotCheckDetailsScreen} />
        <Stack.Screen name="EducatorEvaluationCenter" component={EducatorEvaluationCenterScreen} />
        <Stack.Screen name="EducatorSummative" component={EducatorSummativeScreen} />
        <Stack.Screen name="EducatorEvaluationDetails" component={EducatorEvaluationDetailsScreen} />
        <Stack.Screen name="EducatorTrainingDashboard" component={EducatorTrainingDashboardScreen} />
        <Stack.Screen name="MyEvaluations" component={MyEvaluationsScreen} />
        <Stack.Screen name="MyEvaluationDetails" component={MyEvaluationDetailsScreen} />
        <Stack.Screen name="DailyClinicalProgress" component={DailyClinicalProgressScreen} />
        <Stack.Screen name="ScheduleBuilder" component={MobileSchedulingUnavailableScreen} />
        <Stack.Screen name="SchedulingMasterData" component={MobileSchedulingUnavailableScreen} />
        <Stack.Screen name="SchedulingEmployeeProfilesReadiness" component={MobileSchedulingUnavailableScreen} />
        <Stack.Screen name="SchedulingEmployeeProfileEditor" component={MobileSchedulingUnavailableScreen} />
        <Stack.Screen name="SchedulingOwnerWorkflow" component={MobileSchedulingUnavailableScreen} />
        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
        <Stack.Screen name="SwapInbox" component={SwapInboxScreen} />
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
        <Stack.Screen name="ExecutiveShowcaseControl" component={ExecutiveShowcaseControlScreen} />
        <Stack.Screen name="PortalNotFound" component={PortalNotFoundScreen} />
      </Stack.Navigator>
    </NavigationContainer>
    <ViewAsBanner />
    <ExecutiveShowcaseBanner
      onExit={() => { if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] }); }}
      onReset={() => { if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] }); }}
    />
    </AppAlertProvider>
    </NotificationProvider>
    </DemoModeProvider>
    </AppControlRuntimeProvider>
    </BiometricLockProvider>
    </AppSessionProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default function App() {
  return (
    <UpdateManagerProvider>
      <PremiumAppearanceProvider>
      <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />
      <DutySyncApp />
      </PremiumAppearanceProvider>
    </UpdateManagerProvider>
  );
}

const baseForceUpdate = {
  screen: {
    flex: 1,
    backgroundColor: colors.cream,
    paddingHorizontal: 24,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  card: {
    width: '100%' as const,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 24,
    alignItems: 'center' as const,
    shadowColor: '#061B35',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 9,
  },
  iconWrap: {
    width: 86,
    height: 86,
    borderRadius: 30,
    backgroundColor: colors.coralSoft,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    marginBottom: 16,
  },
  kicker: { color: colors.coral, fontSize: 14, fontWeight: '900' as const },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' as const, marginTop: 8, textAlign: 'center' as const },
  message: { color: colors.mutedText, fontSize: 15, lineHeight: 22, fontWeight: '800' as const, marginTop: 10, textAlign: 'center' as const },
  meta: { color: colors.mutedText, fontSize: 12, fontWeight: '900' as const, marginTop: 12 },
  primaryButton: {
    width: '100%' as const,
    minHeight: 54,
    borderRadius: 18,
    backgroundColor: colors.navy,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    flexDirection: 'row' as const,
    gap: 8,
    marginTop: 20,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' as const },
  secondaryButton: {
    width: '100%' as const,
    minHeight: 50,
    borderRadius: 17,
    backgroundColor: colors.cream2,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '900' as const },
};

const baseBadge = {
  offlineBanner: { backgroundColor: '#FFF4D6', borderBottomWidth: 1, borderBottomColor: '#E7C868', paddingHorizontal: 16, paddingVertical: 9 },
  offlineText: { color: '#5C4711', fontSize: 12, fontWeight: '800' as const, lineHeight: 17, textAlign: 'center' as const },
  wrap: {
    position: 'absolute' as const,
    top: -4,
    right: -7,
    backgroundColor: colors.coral,
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  text: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' as const },
  tabLabel: { fontSize: 10, fontWeight: '900' as const, lineHeight: 13, textAlign: 'center' as const, letterSpacing: 0 },
};

const baseOnboarding = {
  screen: {
    flex: 1,
    backgroundColor: colors.cream,
  },
  scroll: {
    flexGrow: 1,
    width: '100%' as const,
    maxWidth: 900,
    alignSelf: 'center' as const,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 18,
  },
  topBar: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const },
  topBarStart: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderColor: colors.lightBorder },
  logoSmall: { width: 54, height: 54, borderRadius: 16 },
  skipBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  skipText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' as const },
  stage: { flex: 1, justifyContent: 'center' as const, alignItems: 'stretch' as const, paddingVertical: 22 },
  stageSignal: { flexDirection: 'row' as const, gap: 12, alignItems: 'center' as const, backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 15 },
  stageIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  stageLabel: { color: colors.coral, fontSize: 10.5, fontWeight: '900' as const, letterSpacing: 0.6 },
  stageCopy: { color: colors.text, fontSize: 13.5, lineHeight: 19, fontWeight: '800' as const, marginTop: 3 },
  heroSkipBtn: { minWidth: 46, height: 46, borderRadius: 17, paddingHorizontal: 10, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroSkipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' as const },
  heroIcon: { width: 132, height: 132, borderRadius: 38, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 24 },
  kicker: { color: colors.coral, fontSize: 16, fontWeight: '900' as const },
  title: { color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: '900' as const, marginTop: 8 },
  body: { color: colors.mutedText, fontSize: 15, lineHeight: 23, fontWeight: '800' as const, marginTop: 12 },
  dots: { flexDirection: 'row' as const, gap: 8, marginTop: 26 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lightBorder },
  dotActive: { width: 28, backgroundColor: colors.coral },
  bottomActions: { gap: 10 },
  row: { flexDirection: 'row' as const, gap: 12, backgroundColor: '#fff', borderRadius: 22, padding: 14, borderWidth: 1, borderColor: colors.lightBorder },
  rowIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '900' as const },
  rowText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '800' as const, marginTop: 3 },
  demoButton: { minHeight: 54, borderRadius: 19, backgroundColor: colors.blueSoft, alignItems: 'center' as const, justifyContent: 'center' as const, flexDirection: 'row' as const, gap: 8 },
  demoButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' as const },
  button: { minHeight: 56, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center' as const, justifyContent: 'center' as const, flexDirection: 'row' as const, gap: 8 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '900' as const },
};
