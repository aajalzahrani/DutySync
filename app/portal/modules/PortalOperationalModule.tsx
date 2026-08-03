import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme';
import type { PortalModuleDefinition } from '../portalModuleRegistry';

export default function PortalOperationalModule({ module, navigation }: { module: PortalModuleDefinition; navigation: any }) {
  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.icon}><Ionicons name={module.icon as any} size={22} color={colors.navy} /></View>
        <View style={styles.headerText}>
          <Text style={styles.title}>{module.title}</Text>
          <Text style={styles.description}>{module.description}</Text>
        </View>
      </View>
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Available actions</Text>
        <View style={styles.actionList}>
          {module.permittedActions.map((action) => (
            <View key={action} style={styles.actionChip}>
              <Text style={styles.actionText}>{action.replaceAll('_', ' ')}</Text>
            </View>
          ))}
        </View>
        {module.mobileRoute ? (
          <Pressable
            accessibilityRole="button"
            style={styles.primaryButton}
            onPress={() => navigation.navigate(module.mobileRoute)}
          >
            <Text style={styles.primaryButtonText}>Open {module.title}</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', gap: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  headerText: { flex: 1 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  description: { color: colors.mutedText, fontSize: 14, lineHeight: 20, marginTop: 4 },
  panel: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 20 },
  panelTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  actionList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  actionChip: { minHeight: 30, justifyContent: 'center', backgroundColor: colors.cream2, borderRadius: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.lightBorder },
  actionText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', textTransform: 'capitalize' },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: colors.navy, borderRadius: 8, paddingHorizontal: 18, marginTop: 20 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
});
