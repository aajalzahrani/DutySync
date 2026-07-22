import React from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export function UpdateOverlay({ visible }: { visible: boolean }) {
  return (
    <Modal
      animationType="fade"
      hardwareAccelerated
      navigationBarTranslucent
      onRequestClose={() => undefined}
      presentationStyle="fullScreen"
      statusBarTranslucent
      transparent={false}
      visible={visible}
    >
      <SafeAreaProvider>
        <SafeAreaView
          accessibilityLabel="DutySync update in progress"
          accessibilityRole="progressbar"
          style={styles.safeArea}
        >
          <View style={styles.content}>
            <Image
              accessibilityIgnoresInvertColors
              accessibilityLabel="DutySync logo"
              source={require('../../assets/icon.png')}
              style={styles.logo}
            />
            <ActivityIndicator
              accessibilityLabel="Downloading DutySync update"
              color="#F17B6B"
              size="large"
              style={styles.spinner}
            />
            <Text style={styles.title}>Updating DutySync</Text>
            <Text style={styles.message}>Installing the latest improvements...</Text>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#061B35',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 40,
  },
  logo: {
    width: 112,
    height: 112,
    borderRadius: 26,
  },
  spinner: {
    marginTop: 34,
  },
  title: {
    marginTop: 24,
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
  },
  message: {
    marginTop: 10,
    color: '#D6E2F0',
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
  },
});
