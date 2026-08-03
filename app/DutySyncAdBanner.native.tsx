import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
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
  const unitId = Platform.OS === 'ios' ? ADS_CONFIG.iosBannerUnitId : ADS_CONFIG.androidBannerUnitId;
  const compact = placement === 'dashboardModal' || placement === 'coverageSettings';

  return (
    <>
      <InternalAnnouncementBanner placement={placement} />
      {adsEnabled === true && unitId ? (
        <View style={[s.wrap, compact && s.compactWrap]}>
          <Text style={s.badge}>Sponsored</Text>
          <BannerAd
            unitId={unitId}
            size={compact ? (BannerAdSize.BANNER || BannerAdSize.ANCHORED_ADAPTIVE_BANNER) : BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
            requestOptions={{ requestNonPersonalizedAdsOnly: false }}
            onAdFailedToLoad={(error: any) => console.log(`Ad failed (${placement})`, error?.message || error)}
          />
        </View>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  wrap: {
    marginTop: 8,
    marginBottom: 18,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    paddingVertical: 6,
  },
  compactWrap: {
    marginTop: 4,
    marginBottom: 10,
    borderRadius: 14,
    paddingVertical: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    marginLeft: 10,
    marginBottom: 6,
    fontSize: 10,
    fontWeight: '900',
    color: colors.mutedText || '#7D8798',
  },
});
