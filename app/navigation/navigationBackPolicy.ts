import { Alert, I18nManager, Platform } from 'react-native';
import { useEffect, useMemo, useRef } from 'react';
import {
  APP_HOME_FALLBACK,
  LOGIN_FALLBACK,
  buildStackGestureOptions,
  createUnsavedChangesCoordinator,
  goBackOrFallback,
  type NavigationFallback,
  type NavigationLike,
} from './navigationBackCore';

export {
  APP_HOME_FALLBACK,
  LOGIN_FALLBACK,
  createUnsavedChangesCoordinator,
  goBackOrFallback,
  type NavigationFallback,
} from './navigationBackCore';

type BeforeRemoveEvent = {
  preventDefault: () => void;
  data: { action: unknown };
};

export function buildRootStackGestureOptions(routeName: string, routeParams?: Record<string, unknown>) {
  return buildStackGestureOptions(Platform.OS, I18nManager.isRTL, routeName, routeParams);
}

export function useUnsavedChangesGuard(
  navigation: NavigationLike | null | undefined,
  dirty: boolean,
  options?: { title?: string; message?: string },
) {
  const title = options?.title || 'Discard changes?';
  const message = options?.message || 'Your unsaved changes will be lost.';
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const coordinator = useMemo(
    () => createUnsavedChangesCoordinator(({ stay, discard }) => {
      Alert.alert(title, message, [
        { text: 'Keep editing', style: 'cancel', onPress: stay },
        { text: 'Discard', style: 'destructive', onPress: discard },
      ], { cancelable: true, onDismiss: stay });
    }),
    [message, title],
  );

  useEffect(() => {
    if (!navigation?.addListener || !navigation?.dispatch) return undefined;
    return navigation.addListener('beforeRemove', (event: BeforeRemoveEvent) => {
      coordinator.handleBeforeRemove(
        dirtyRef.current,
        event,
        (action) => navigation.dispatch?.(action),
      );
    });
  }, [coordinator, navigation]);

  return {
    allowNextExit: coordinator.allowNextExit,
  };
}
