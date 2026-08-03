import React, { Suspense } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors } from '../../theme';
import { normalizeRole } from '../../roles';
import type { PortalModuleDefinition, PortalModuleKey } from '../portalModuleRegistry';

const moduleScreens: Partial<Record<PortalModuleKey, React.LazyExoticComponent<React.ComponentType<any>>>> = {
  dashboard: React.lazy(() => import('../../OperationsDashboardScreen')),
  requests: React.lazy(() => import('../../RequestsScreen')),
  bookings: React.lazy(() => import('../../BookingsScreen')),
  swaps: React.lazy(() => import('../../SwapApprovalsScreen')),
  staff: React.lazy(() => import('../../StaffDirectoryScreen')),
  schedules: React.lazy(() => import('../../StaffScheduleLookupScreen')),
  events: React.lazy(() => import('../../EventsScreen')),
  education: React.lazy(() => import('../../EducationalActivityManagementScreen')),
  alerts: React.lazy(() => import('../../AlertsScreen')),
  access: React.lazy(() => import('../../AccessRequestsScreen')),
  resources: React.lazy(() => import('../../RespiratoryEquipmentScreen')),
  reports: React.lazy(() => import('../../ReportsScreen')),
};

type PortalAction = { title: string; route: string; icon: string; ownerOrOperation?: boolean; ownerOnly?: boolean };

const moduleActions: Partial<Record<PortalModuleKey, readonly PortalAction[]>> = {
  dashboard: [
    { title: 'Load Stats', route: 'LoadStats', icon: 'stats-chart-outline' },
    { title: 'Coverage Settings', route: 'IdealSettings', icon: 'options-outline', ownerOrOperation: true },
  ],
  requests: [
    { title: 'Request Settings', route: 'RequestSettings', icon: 'settings-outline', ownerOrOperation: true },
  ],
  swaps: [
    { title: 'Swap Inbox', route: 'SwapInbox', icon: 'mail-outline' },
  ],
  staff: [
    { title: 'Employee Management', route: 'EmployeeManagement', icon: 'people-circle-outline', ownerOrOperation: true },
    { title: 'Personnel Files', route: 'StaffPersonnelFileLookupScreen', icon: 'folder-open-outline' },
    { title: 'Orientee Directory', route: 'OrienteeDirectory', icon: 'school-outline' },
  ],
  education: [
    { title: 'Activities', route: 'EducationalActivities', icon: 'calendar-outline' },
    { title: 'Create Activity', route: 'EducationalActivityEditor', icon: 'add-circle-outline', ownerOrOperation: true },
  ],
  access: [
    { title: 'Password Reset', route: 'OwnerPasswordReset', icon: 'key-outline', ownerOnly: true },
  ],
  resources: [
    { title: 'Equipment Settings', route: 'RespiratoryEquipmentAdmin', icon: 'settings-outline', ownerOrOperation: true },
    { title: 'Helpful Tools', route: 'HelpfulTools', icon: 'construct-outline' },
  ],
};

export default function PortalOperationalModule({ module, navigation, session }: {
  module: PortalModuleDefinition;
  navigation: any;
  session: any;
}) {
  const Screen = moduleScreens[module.key];
  const user = session?.currentUser || null;
  const role = normalizeRole(session?.canonicalRole || user?.role);
  const actions = (moduleActions[module.key] || []).filter((action) => {
    if (action.ownerOnly) return role === 'owner';
    if (action.ownerOrOperation) return role === 'owner' || role === 'operation';
    return true;
  });

  return (
    <View style={styles.content}>
      <View style={styles.moduleBar}>
        <View style={styles.moduleIdentity}>
          <View style={styles.icon}><Ionicons name={module.icon as any} size={21} color={colors.navy} /></View>
          <Text style={styles.description}>{module.description}</Text>
        </View>
        {actions.length ? (
          <View style={styles.actions}>
            {actions.map((action) => (
              <Pressable
                key={action.route}
                accessibilityRole="button"
                style={styles.actionButton}
                onPress={() => navigation.navigate(action.route, { user })}
              >
                <Ionicons name={action.icon as any} size={17} color={colors.text} />
                <Text style={styles.actionText}>{action.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {Screen ? (
        <View style={styles.screenHost}>
          <Suspense fallback={<View style={styles.loading}><ActivityIndicator color={colors.coral} /><Text style={styles.loadingText}>Loading {module.title}</Text></View>}>
            <Screen navigation={navigation} route={{ name: module.mobileRoute || module.key, params: { user, portal: true } }} />
          </Suspense>
        </View>
      ) : (
        <View style={styles.unavailable}><Text style={styles.unavailableText}>This module is unavailable.</Text></View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, width: '100%', minHeight: 0, gap: 12 },
  moduleBar: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  moduleIdentity: { minWidth: 220, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  icon: { width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  description: { flex: 1, color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 7 },
  actionButton: { minHeight: 39, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 7, paddingHorizontal: 11 },
  actionText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  screenHost: { flex: 1, minHeight: 560, overflow: 'hidden', backgroundColor: colors.cream },
  loading: { flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  unavailable: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  unavailableText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
});
