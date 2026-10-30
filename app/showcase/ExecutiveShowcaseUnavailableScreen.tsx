import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';

export default function ExecutiveShowcaseUnavailableScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.showcaseUnavailable);
  const s = appearance.styles;
  const title = String(route?.params?.showcaseTitle || 'Feature unavailable');
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.card}>
        <View style={s.iconWrap}>
          <Ionicons name="shield-checkmark-outline" size={30} color={appearance.color(colors.coral, 'accent')} />
        </View>
        <Text style={s.kicker}>EXECUTIVE SHOWCASE</Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.body}>
          This area is intentionally excluded from the current 30-minute showcase. Your production account and data remain protected.
        </Text>
        <TouchableOpacity style={s.button} onPress={() => navigation.navigate('MainTabs', { screen: 'HomeTab' })} activeOpacity={0.88}>
          <Text style={s.buttonText}>Back to Showcase</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream, justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#fff', borderRadius: 30, padding: 26, borderWidth: 1, borderColor: colors.lightBorder || colors.border, shadowColor: colors.navy, shadowOpacity: 0.10, shadowRadius: 24, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  iconWrap: { width: 62, height: 62, borderRadius: 20, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900', letterSpacing: 2.1, marginBottom: 8 },
  title: { color: colors.navy, fontSize: 32, fontWeight: '900', letterSpacing: -0.8 },
  body: { color: colors.mutedText || colors.subtle, fontSize: 16, lineHeight: 24, fontWeight: '700', marginTop: 12 },
  button: { backgroundColor: colors.navy, borderRadius: 18, paddingVertical: 16, alignItems: 'center', marginTop: 24 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '900' },
});
