import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { ADS_CONFIG, fetchAdsEnabledFromFirebase, getCachedAdsEnabled } from './adConfig';
import InternalAnnouncementBanner from './appControl/InternalAnnouncementBanner';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';

type AdPlacement =
  | 'profile'
  | 'dashboard'
  | 'dashboardModal'
  | 'coverageSettings'
  | 'requestsMain'
  | 'requestForm'
  | 'swapInbox'
  | 'default';

function useFirebaseAdsEnabled(disabled = false) {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (disabled) {
      setEnabled(false);
      return;
    }

    let alive = true;

    async function load() {
      const cached = await getCachedAdsEnabled();
      if (alive && cached !== null) setEnabled(ADS_CONFIG.enabled && cached);

      const remoteEnabled = await fetchAdsEnabledFromFirebase();
      if (alive) setEnabled(remoteEnabled);
    }

    load();

    return () => {
      alive = false;
    };
  }, [disabled]);

  return enabled;
}

export default function DutySyncAdBanner({
  placement = 'default',
}: {
  placement?: AdPlacement;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.sponsoredWeb);
  const s = appearance.styles;
  const session = useAppSession();
  const adsEnabled = useFirebaseAdsEnabled(session.isShowcaseActive);
  const compact = placement === 'dashboardModal' || placement === 'coverageSettings';
  if (session.isShowcaseActive) return null;

  return (
    <>
      <InternalAnnouncementBanner placement={placement} />
      {adsEnabled === true && Platform.OS === 'web' ? (
        <View style={[s.placeholder, compact && s.compactPlaceholder]}>
          <Text style={s.badge}>Sponsored</Text>
          <Text style={s.title}>Ads appear on supported mobile builds only</Text>
        </View>
      ) : null}
    </>
  );
}

const baseReviewedStyles = StyleSheet.create({
  placeholder: {
    marginTop: 8,
    marginBottom: 18,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    padding: 10,
  },
  compactPlaceholder: {
    marginTop: 4,
    marginBottom: 10,
    borderRadius: 14,
    padding: 8,
  },
  badge: {
    alignSelf: 'flex-start',
    marginBottom: 6,
    fontSize: 10,
    fontWeight: '900',
    color: colors.mutedText || '#7D8798',
  },
  title: {
    color: colors.text || '#10213D',
    fontSize: 13,
    fontWeight: '900',
  },
});
