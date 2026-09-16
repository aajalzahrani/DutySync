import { Alert, BackHandler, I18nManager, Platform } from 'react-native';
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


export function useAndroidNoHistoryBackFallback(
  navigation: NavigationLike | null | undefined,
  fallback: NavigationFallback,
  enabled = true,
) {
  const focusedRef = useRef(false);
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android' || !navigation) return undefined;
    try { focusedRef.current = navigation.isFocused?.() === true; } catch { focusedRef.current = false; }
    const removeFocus = navigation.addListener?.('focus', () => { focusedRef.current = true; });
    const removeBlur = navigation.addListener?.('blur', () => { focusedRef.current = false; });
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!focusedRef.current) return false;
      try {
        if (navigation.canGoBack?.() === true) return false;
      } catch {
        return false;
      }
      if (typeof navigation.reset === 'function') {
        try {
          navigation.reset({
            index: 0,
            routes: [{ name: fallbackRef.current.name, params: fallbackRef.current.params }],
          });
          return true;
        } catch {
          // Fall through to the shared safe fallback if a navigator does not accept reset.
        }
      }
      return goBackOrFallback(navigation, fallbackRef.current);
    });
    return () => {
      focusedRef.current = false;
      subscription.remove();
      if (typeof removeFocus === 'function') removeFocus();
      if (typeof removeBlur === 'function') removeBlur();
    };
  }, [enabled, navigation]);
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
