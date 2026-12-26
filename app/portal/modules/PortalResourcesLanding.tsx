import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { portalTheme, usePortalStyles, type PortalTheme } from '../ui/portalTheme';
import { PortalCard, PortalPage } from '../ui/PortalPrimitives';

const resources = [
  { title: 'Resource Tables', description: 'Operational reference tables.', route: 'ResourceTable', icon: 'list-outline' },
  { title: 'Respiratory Equipment', description: 'Equipment directory and readiness.', route: 'RespiratoryEquipment', icon: 'medical-outline' },
  { title: 'Helpful Tools', description: 'Clinical and operational utilities.', route: 'HelpfulTools', icon: 'construct-outline' },
] as const;

export default function PortalResourcesLanding({ navigation }: { navigation: any }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <PortalPage>
      <View style={styles.grid}>
        {resources.map((resource) => (
          <Pressable
            key={resource.route}
            accessibilityRole="link"
            onPress={() => navigation.navigate(resource.route)}
            style={({ hovered, focused, pressed }: any) => [styles.link, hovered && styles.linkHover, focused && styles.focused, pressed && styles.pressed]}
          >
            <PortalCard style={styles.card}>
              <View style={styles.icon}><Ionicons name={resource.icon as any} size={23} color={portalTheme.colors.iconPrimary} /></View>
              <Text style={styles.title}>{resource.title}</Text>
              <Text style={styles.description}>{resource.description}</Text>
              <View style={styles.openRow}><Text style={styles.openText}>Open</Text><Ionicons name="arrow-forward" size={16} color={portalTheme.colors.coral} /></View>
            </PortalCard>
          </Pressable>
        ))}
      </View>
    </PortalPage>
  );
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  link: { width: 280, maxWidth: '100%', borderRadius: portalTheme.radius.md },
  linkHover: { transform: [{ translateY: -2 }] },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.82 },
  card: { minHeight: 190 },
  icon: { width: 42, height: 42, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft },
  title: { ...portalTheme.typography.sectionTitle, color: portalTheme.colors.text, marginTop: 16 },
  description: { ...portalTheme.typography.body, color: portalTheme.colors.muted, marginTop: 6, flex: 1 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18 },
  openText: { fontSize: 12, fontWeight: '900', color: portalTheme.colors.coral },
});
const styles = createPortalStyles(portalTheme);
