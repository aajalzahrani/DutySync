import React from 'react';
import { Platform } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';

export default function SemanticDateTimePicker(props:React.ComponentProps<typeof DateTimePicker>) {
  const {palette,resolved}=usePremiumAppearance();
  return <DateTimePicker {...props} {...(Platform.OS==='ios'&&resolved==='dark'?{themeVariant:'dark' as const,textColor:palette.text}:{})} />;
}
