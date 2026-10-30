import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useDutySyncUI } from './DutySyncUI';
import OperationsPulseContent from './operationsPulse/OperationsPulseContent';
import { useAppSession } from './session/AppSessionContext';

export default function ReportsScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <OperationsPulseContent
        user={user}
        navigation={navigation}
        presentation={isPortalPresentation ? 'web' : 'mobile'}
      />
    </SafeAreaView>
  );
}
