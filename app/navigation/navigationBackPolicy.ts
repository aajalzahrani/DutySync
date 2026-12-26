import { Alert, BackHandler, I18nManager, Platform } from 'react-native';
import { CommonActions } from '@react-navigation/native';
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


type AndroidNavigationRefLike = NavigationLike & {
  isReady?: () => boolean;
  getRootState?: () => any;
  getCurrentRoute?: () => { name?: string } | undefined;
};

type AndroidBackPlan =
  | { kind: 'stack_back' }
  | { kind: 'tab_back'; targetKey: string }
  | { kind: 'tab_home' }
  | { kind: 'exit' }
  | { kind: 'defer' };

function indexedRoute(state: any) {
  const routes = Array.isArray(state?.routes) ? state.routes : [];
  if (!routes.length) return null;
  const rawIndex = Number(state?.index);
  const index = Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < routes.length
    ? rawIndex
    : routes.length - 1;
  return { route: routes[index], index, routes };
}

function resolveAndroidBackPlan(rootState: any, currentRouteName = ''): AndroidBackPlan {
  const root = indexedRoute(rootState);
  if (!root?.route) return { kind: 'defer' };

  if (root.route.name !== 'MainTabs') {
    return root.index > 0 ? { kind: 'stack_back' } : { kind: 'defer' };
  }

  const tabState = root.route.state;
  const tab = indexedRoute(tabState);
  const activeTabName = String(tab?.route?.name || currentRouteName || '');
  const activeTabKey = String(tab?.route?.key || '');
  const tabHistory = Array.isArray(tabState?.history)
    ? tabState.history.filter((entry: any) => entry?.type === 'route' && entry?.key)
    : [];
  const hasPreviousTab = !!activeTabKey && tabHistory
    .slice(0, -1)
    .some((entry: any) => String(entry.key) !== activeTabKey);

  if (hasPreviousTab && typeof tabState?.key === 'string' && tabState.key) {
    return { kind: 'tab_back', targetKey: tabState.key };
  }
  if (activeTabName && activeTabName !== 'HomeTab' && activeTabName !== 'MainTabs') {
    return { kind: 'tab_home' };
  }
  return { kind: 'exit' };
}

export function useAndroidAppBackCoordinator(
  navigationRef: AndroidNavigationRefLike | null | undefined,
) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !navigationRef) return undefined;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      try {
        if (navigationRef.isReady?.() !== true) return false;
        const rootState = navigationRef.getRootState?.();
        const currentRouteName = String(navigationRef.getCurrentRoute?.()?.name || '');
        const plan = resolveAndroidBackPlan(rootState, currentRouteName);

        if (plan.kind === 'stack_back') {
          if (typeof navigationRef.goBack !== 'function') return false;
          navigationRef.goBack();
          return true;
        }

        if (plan.kind === 'tab_back') {
          if (typeof navigationRef.dispatch !== 'function') return false;
          navigationRef.dispatch({
            ...CommonActions.goBack(),
            target: plan.targetKey,
          });
          return true;
        }

        if (plan.kind === 'tab_home') {
          if (typeof navigationRef.navigate !== 'function') return false;
          navigationRef.navigate('MainTabs', { screen: 'HomeTab' });
          return true;
        }

        // Android may close the Activity only from the real Home root.
        // Root screens with no history defer to their screen-level safe fallback.
        return false;
      } catch {
        return false;
      }
    });

    return () => subscription.remove();
  }, [navigationRef]);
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
        if (navigation.canGoBack?.() === true) {
          if (typeof navigation.goBack !== 'function') return false;
          navigation.goBack();
          return true;
        }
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
