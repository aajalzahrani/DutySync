import React, { Component, Suspense } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { normalizeRole } from '../../roles';
import type { PortalModuleDefinition } from '../portalModuleRegistry';
import { PortalButton, PortalEmptyState } from '../ui/PortalPrimitives';
import { portalTheme, usePortalStyles, type PortalTheme } from '../ui/portalTheme';
import { permittedPortalActions, portalModuleScreens } from './portalOperationalContracts';

class PortalModuleBoundary extends Component<{ title: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: { title: string }) {
    if (previous.title !== this.props.title && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <PortalEmptyState title={`${this.props.title} is unavailable`} message="The module could not be displayed. Other portal modules remain available." icon="warning-outline" />;
    return this.props.children;
  }
}

export default function PortalOperationalModule({ module, navigation, session }: { module: PortalModuleDefinition; navigation: any; session: any }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const Screen = portalModuleScreens[module.key];
  const user = session?.currentUser || null;
  const role = normalizeRole(session?.canonicalRole || user?.role);
  const actions = permittedPortalActions(module.key, role);

  return (
    <View style={styles.content}>
      <View style={styles.moduleToolbar}>
        <View style={styles.moduleIdentity}>
          <View style={styles.icon}><Ionicons name={module.icon as any} size={19} color={portalTheme.colors.iconPrimary} /></View>
          <Text style={styles.description}>{module.description}</Text>
        </View>
        {actions.length ? <View style={styles.actions}>{actions.map((action) => <PortalButton key={action.route} label={action.title} icon={action.icon} onPress={() => navigation.navigate(action.route, { user })} />)}</View> : null}
      </View>

      <PortalModuleBoundary title={module.title}>
        {Screen ? (
          <View {...({ dataSet: { portalModule: module.key } } as any)} style={[styles.screenHost, module.key === 'dashboard' && styles.dashboardHost]}>
            <Suspense fallback={<View style={styles.loading}><ActivityIndicator color={portalTheme.colors.coral} /><Text style={styles.loadingText}>Loading {module.title}</Text></View>}>
              <Screen navigation={navigation} route={{ name: module.mobileRoute || module.key, params: { user, portal: true, presentation: 'web' } }} />
            </Suspense>
          </View>
        ) : <PortalEmptyState title="Module unavailable" message="This module is not available in the current portal build." />}
      </PortalModuleBoundary>
    </View>
  );
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  content: { flex: 1, minHeight: 0, width: '100%', gap: 10 },
  moduleToolbar: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  moduleIdentity: { minWidth: 240, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft, borderWidth: 1, borderColor: '#F7D5CF' },
  description: { flex: 1, color: portalTheme.colors.muted, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 7 },
  screenHost: {
    flex: 1,
    minHeight: 560,
    overflow: 'hidden',
    backgroundColor: portalTheme.colors.surface,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    borderRadius: portalTheme.radius.lg,
    ...portalTheme.shadows.card,
  },
  dashboardHost: { backgroundColor: portalTheme.colors.canvas, borderColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  loading: { minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: portalTheme.colors.muted, fontSize: 12, fontWeight: '800' },
});
const styles = createPortalStyles(portalTheme);
