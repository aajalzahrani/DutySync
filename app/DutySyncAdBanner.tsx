import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { ADS_CONFIG } from './adConfig';
import { colors } from './theme';

export default function DutySyncAdBanner({ placement = 'default' }: { placement?: 'profile' | 'dashboard' | 'default' }) {
  const unitId = Platform.OS === 'ios' ? ADS_CONFIG.iosBannerUnitId : ADS_CONFIG.androidBannerUnitId;

  if (!ADS_CONFIG.enabled || !unitId) {
    return (
      <View style={s.placeholder}>
        <Text style={s.badge}>Sponsored</Text>
        <Text style={s.title}>Commercial Ad Space</Text>
      </View>
    );
  }

  return (
    <View style={s.wrap}>
      <Text style={s.badge}>Sponsored</Text>
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: false }}
        onAdFailedToLoad={(error) => console.log(`Ad failed (${placement})`, error?.message || error)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    marginTop: 12,
    marginBottom: 96,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    paddingVertical: 8,
  },
  placeholder: {
    marginTop: 12,
    marginBottom: 96,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    padding: 12,
  },
  badge: {
    alignSelf: 'flex-start',
    marginLeft: 10,
    marginBottom: 6,
    fontSize: 10,
    fontWeight: '900',
    color: colors.mutedText || '#7D8798',
  },
  title: { color: colors.text || '#10213D', fontSize: 13, fontWeight: '900' },
});