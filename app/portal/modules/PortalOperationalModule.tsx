import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React, { Suspense } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { colors } from '../../theme';
import { normalizeRole } from '../../roles';
import type { PortalModuleDefinition, PortalModuleKey } from '../portalModuleRegistry';
import { permittedPortalActions, portalModuleScreens } from './portalOperationalContracts';

export default function PortalOperationalModule({ module, navigation, session }: {
  module: PortalModuleDefinition;
  navigation: any;
  session: any;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.portalOperational);
  const styles = appearance.styles;
  const Screen = portalModuleScreens[module.key];
  const user = session?.currentUser || null;
  const role = normalizeRole(session?.canonicalRole || user?.role);
  const actions = permittedPortalActions(module.key, role);

  return (
    <View style={styles.content}>
      <View style={styles.moduleBar}>
        <View style={styles.moduleIdentity}>
          <View style={styles.icon}><Ionicons name={module.icon as any} size={21} color={appearance.color(colors.navy, 'text')} /></View>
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
                <Ionicons name={action.icon as any} size={17} color={appearance.color(colors.text, 'text')} />
                <Text style={styles.actionText}>{action.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {Screen ? (
        <View style={styles.screenHost}>
          <Suspense fallback={<View style={styles.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={styles.loadingText}>Loading {module.title}</Text></View>}>
            <Screen navigation={navigation} route={{ name: module.mobileRoute || module.key, params: { user, portal: true } }} />
          </Suspense>
        </View>
      ) : (
        <View style={styles.unavailable}><Text style={styles.unavailableText}>This module is unavailable.</Text></View>
      )}
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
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
