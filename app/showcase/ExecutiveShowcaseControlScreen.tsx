import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { useAppSession } from '../session/AppSessionContext';
import { colors } from '../theme';
import ProfileJourneyHero from '../profile/ProfileJourneyChrome';

export default function ExecutiveShowcaseControlScreen({ navigation }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.showcaseControl);
  const s = appearance.styles;
  const session = useAppSession();

  if (session.canonicalRole !== 'owner' || session.isShowcaseActive || session.isViewAsActive) {
    return (
      <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
        <View style={s.deniedCard}>
          <Ionicons name="lock-closed-outline" size={32} color={appearance.color(colors.coral, 'accent')} />
          <Text style={s.deniedTitle}>Owner access required</Text>
          <Text style={s.deniedText}>Executive Showcase assignments are available from the Owner account.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <ProfileJourneyHero
          title="Executive Showcase"
          subtitle="Assign the experience to a separate employee account."
          eyebrow="OWNER SHOWCASE CONTROL"
          kind="owner"
          tone="amber"
          onBack={() => navigation.goBack()}
        />

        <View style={s.hero}>
          <View style={s.heroBadge}><Ionicons name="shield-checkmark-outline" size={20} color="#fff" /><Text style={s.heroBadgeText}>USER-ASSIGNED PREVIEW</Text></View>
          <Text style={s.heroNumber}>30</Text>
          <Text style={s.heroUnit}>minutes per preview</Text>
          <View style={s.heroRule} />
          <Text style={s.heroCopy}>The assigned user signs in with their account and explores a temporary preview. Changes made in the preview do not affect live data.</Text>
        </View>

        <View style={s.card}>
          <View style={s.step}><Text style={s.stepNumber}>1</Text><View style={s.stepText}><Text style={s.stepTitle}>Open Employee Management</Text><Text style={s.stepBody}>Search for the separate account you want to use for the presentation.</Text></View></View>
          <View style={s.rule} />
          <View style={s.step}><Text style={s.stepNumber}>2</Text><View style={s.stepText}><Text style={s.stepTitle}>Enable Executive Showcase</Text><Text style={s.stepBody}>Choose exactly which supported features the account can explore.</Text></View></View>
          <View style={s.rule} />
          <View style={s.step}><Text style={s.stepNumber}>3</Text><View style={s.stepText}><Text style={s.stepTitle}>Sign in on the presentation device</Text><Text style={s.stepBody}>The preview refreshes automatically every 30 minutes.</Text></View></View>
        </View>

        <View style={s.ownerSafety}>
          <Ionicons name="person-circle-outline" size={24} color={appearance.color(colors.sage, 'success')} />
          <View style={{ flex: 1 }}>
            <Text style={s.ownerSafetyTitle}>Primary Owner protection</Text>
            <Text style={s.ownerSafetyBody}>The Primary Owner account and the currently managing account cannot be assigned Executive Showcase from Employee Management.</Text>
          </View>
        </View>

        <TouchableOpacity style={s.primaryButton} onPress={() => navigation.navigate('EmployeeManagement')} activeOpacity={0.88}>
          <Ionicons name="people-outline" size={19} color={appearance.color(colors.navy, 'onAction')} />
          <Text style={s.primaryButtonText}>Open Employee Management</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { width: '100%', maxWidth: 920, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 48 },
  back: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginBottom: 20, borderWidth: 1, borderColor: colors.lightBorder || colors.border },
  brand: { color: colors.coral, fontSize: 15, fontWeight: '900', letterSpacing: 0.4 },
  title: { color: colors.navy, fontSize: 36, fontWeight: '900', letterSpacing: -1.1, marginTop: 2 },
  subtitle: { color: colors.mutedText || colors.subtle, fontSize: 16, fontWeight: '700', lineHeight: 24, marginTop: 8, marginBottom: 22 },
  hero: { marginTop: 16, backgroundColor: colors.navy, borderRadius: 28, padding: 22, overflow: 'hidden' },
  heroBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  heroBadgeText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  heroNumber: { color: '#fff', fontSize: 68, lineHeight: 75, fontWeight: '900', marginTop: 18, letterSpacing: -2 },
  heroUnit: { color: '#fff', fontSize: 17, fontWeight: '900', marginTop: -7 },
  heroRule: { height: 1, backgroundColor: 'rgba(255,255,255,0.14)', marginVertical: 18 },
  heroCopy: { color: '#D6E0EC', fontSize: 14, lineHeight: 21, fontWeight: '700' },
  card: { marginTop: 20, backgroundColor: '#fff', borderRadius: 26, padding: 18, borderWidth: 1, borderColor: colors.lightBorder || colors.border },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNumber: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.coralSoft, color: colors.coral, textAlign: 'center', textAlignVertical: 'center', lineHeight: 34, fontSize: 14, fontWeight: '900', overflow: 'hidden' },
  stepText: { flex: 1, paddingTop: 1 },
  stepTitle: { color: colors.navy, fontSize: 15, fontWeight: '900' },
  stepBody: { color: colors.mutedText || colors.subtle, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.lightBorder || colors.border, marginVertical: 15, marginLeft: 46 },
  ownerSafety: { marginTop: 16, flexDirection: 'row', gap: 12, backgroundColor: colors.sageSoft, borderRadius: 20, padding: 16 },
  ownerSafetyTitle: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  ownerSafetyBody: { color: colors.mutedText || colors.subtle, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  primaryButton: { marginTop: 18, minHeight: 58, borderRadius: 20, backgroundColor: colors.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  primaryButtonText: { color: colors.navy, fontSize: 16, fontWeight: '900' },
  deniedCard: { margin: 24, padding: 26, borderRadius: 28, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder || colors.border },
  deniedTitle: { color: colors.navy, fontSize: 25, fontWeight: '900', marginTop: 16 },
  deniedText: { color: colors.mutedText || colors.subtle, fontSize: 15, lineHeight: 22, fontWeight: '700', marginTop: 8 },
});
