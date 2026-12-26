import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDutySyncUI } from './DutySyncUI';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';

export default function ReportsScreen({ route }: any) {
  const ui = useDutySyncUI();
  const appearanceColor = useAppearanceColor();
  const isPortalPresentation = route?.params?.presentation === 'web';

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <View style={styles.container}>
        <Ionicons name="bar-chart-outline" size={48} color={appearanceColor('#8E8E93', 'secondary')} />
        <Text style={[styles.title, { color: appearanceColor('#1C1C1E', 'text') }]}>
          Reports is being updated
        </Text>
        <Text style={[styles.subtitle, { color: appearanceColor('#8E8E93', 'secondary') }]}>
          Operations Pulse has been retired. A new reporting experience is coming soon.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  title: { fontSize: 18, fontWeight: '600', marginTop: 16, textAlign: 'center' },
  subtitle: { fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 },
});
