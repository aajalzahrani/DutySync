import { Platform } from 'react-native';
import { AdsConsent, MobileAds } from 'react-native-google-mobile-ads';

export async function preparePlatformAds() {
  if (Platform.OS !== 'ios') return;

  try {
    const consentInfo = await AdsConsent.gatherConsent();
    if (consentInfo?.canRequestAds) {
      await MobileAds().initialize();
      console.log('Mobile Ads initialized for iOS.');
      return;
    }

    console.log('Mobile Ads consent gathered, but canRequestAds is false on iOS.');
  } catch (error) {
    console.log('Ads consent bootstrap error:', error);
    try {
      await MobileAds().initialize();
      console.log('Mobile Ads initialized for iOS after consent fallback.');
    } catch (initError) {
      console.log('Mobile Ads fallback initialization error:', initError);
    }
  }
}
