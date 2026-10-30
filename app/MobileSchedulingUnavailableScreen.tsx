import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { roleKey } from './DutySyncUI';
import {
  MOBILE_SCHEDULING_DISABLED_MESSAGE,
  MOBILE_SCHEDULING_DISABLED_TITLE,
  buildMobileSchedulingDisabledNotice,
} from './mobileSchedulingOperations';
import { colors } from './theme';

export default function MobileSchedulingUnavailableScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.mobileSchedulingUnavailable);
  const s = appearance.styles;
  const user = route?.params?.user || {};
  const redirected = useRef(false);

  useEffect(() => {
    if (redirected.current) return;
    redirected.current = true;

    const role = roleKey(user?.role);
    const managementDestination = ['owner', 'operation'].includes(role);

    if (managementDestination) {
      navigation.replace('Dashboard', {
        user,
        mobileSchedulingDisabledNotice: buildMobileSchedulingDisabledNotice(route?.name),
      });
      return;
    }

    navigation.replace('MainTabs', { user, screen: 'HomeTab' });
  }, [navigation, route?.name, user]);

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <ActivityIndicator color={colors.coral} />
      <Text style={s.title}>{MOBILE_SCHEDULING_DISABLED_TITLE}</Text>
      <Text style={s.message}>{MOBILE_SCHEDULING_DISABLED_MESSAGE}</Text>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 28,
    backgroundColor: colors.cream,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
  },
  message: {
    color: colors.mutedText,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
  },
});
