import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { ADS_CONFIG, fetchAdsEnabledFromFirebase, getCachedAdsEnabled } from './adConfig';
import InternalAnnouncementBanner from './appControl/InternalAnnouncementBanner';
import { colors } from './theme';

type AdPlacement =
  | 'profile'
  | 'dashboard'
  | 'dashboardModal'
  | 'coverageSettings'
  | 'requestsMain'
  | 'requestForm'
  | 'swapInbox'
  | 'default';

function useFirebaseAdsEnabled() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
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
  }, []);

  return enabled;
}

export default function DutySyncAdBanner({
  placement = 'default',
}: {
  placement?: AdPlacement;
}) {
  const adsEnabled = useFirebaseAdsEnabled();
  const compact = placement === 'dashboardModal' || placement === 'coverageSettings';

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

const s = StyleSheet.create({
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
