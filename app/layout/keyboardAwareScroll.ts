import { Platform } from 'react-native';

export const keyboardAwareScrollProps = Object.freeze({
  keyboardShouldPersistTaps: 'handled' as const,
  keyboardDismissMode: Platform.OS === 'ios' ? 'interactive' as const : 'on-drag' as const,
  automaticallyAdjustKeyboardInsets: Platform.OS === 'ios',
});
