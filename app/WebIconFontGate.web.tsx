import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';

type Props = {
  children: React.ReactNode;
};

export default function WebIconFontGate({ children }: Props) {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
  });

  React.useEffect(() => {
    if (fontError) {
      console.error('DutySync web icon font failed to load.', fontError);
    }
  }, [fontError]);

  if (!fontsLoaded && !fontError) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#FFF9F2',
        }}
      >
        <ActivityIndicator size="large" color="#FF6F61" />
      </View>
    );
  }

  return <>{children}</>;
}
