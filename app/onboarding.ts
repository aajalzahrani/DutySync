import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_KEY = 'dutysync:onboarding:v3';

export async function hasCompletedOnboarding() {
  return (await AsyncStorage.getItem(ONBOARDING_KEY)) === 'done';
}

export async function markOnboardingComplete() {
  await AsyncStorage.setItem(ONBOARDING_KEY, 'done');
}
