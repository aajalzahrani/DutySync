import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import React, { type PropsWithChildren, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { createStartupUpdateSingleFlight } from './updateManagerCore';
import { UpdateOverlay } from './UpdateOverlay';

const startupUpdateOperation = createStartupUpdateSingleFlight();

export function UpdateManagerProvider({ children }: PropsWithChildren) {
  const [overlayVisible, setOverlayVisible] = useState(false);

  useEffect(() => {
    let mounted = true;

    void startupUpdateOperation.run({
      platform: Platform.OS,
      development: __DEV__,
      updatesEnabled: Updates.isEnabled,
      emergencyLaunch: Updates.isEmergencyLaunch,
      currentUpdateId: Updates.updateId,
      storage: AsyncStorage,
      checkForUpdate: Updates.checkForUpdateAsync,
      fetchUpdate: Updates.fetchUpdateAsync,
      reload: Updates.reloadAsync,
      onOverlayChange: (visible) => {
        if (mounted) setOverlayVisible(visible);
      },
    });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <>
      {children}
      <UpdateOverlay visible={overlayVisible} />
    </>
  );
}
