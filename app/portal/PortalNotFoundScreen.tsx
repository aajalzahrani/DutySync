import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';

export default function PortalNotFoundScreen({ navigation }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.portalNotFound);
  const styles = appearance.styles;
  return (
    <SafeAreaView style={styles.screen}>
      <Text style={styles.code}>404</Text>
      <Text style={styles.title}>Page not found</Text>
      <Text style={styles.message}>The requested DutySync page is unavailable.</Text>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => navigation.replace('OperationsPortal', { module: 'dashboard' })}>
        <Text style={styles.buttonText}>Open Operations Dashboard</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.cream },
  code: { color: colors.coral, fontSize: 14, fontWeight: '900' },
  title: { color: colors.text, fontSize: 28, fontWeight: '900', marginTop: 8 },
  message: { color: colors.mutedText, fontSize: 15, marginTop: 8, textAlign: 'center' },
  button: { minHeight: 48, justifyContent: 'center', backgroundColor: colors.navy, borderRadius: 8, paddingHorizontal: 18, marginTop: 22 },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
