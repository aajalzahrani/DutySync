export type NavigationFallback = {
  name: string;
  params?: Record<string, unknown>;
};

export type NavigationLike = {
  canGoBack?: () => boolean;
  isFocused?: () => boolean;
  goBack?: () => void;
  navigate?: (name: string, params?: Record<string, unknown>) => void;
  reset?: (state: { index: number; routes: Array<{ name: string; params?: Record<string, unknown> }> }) => void;
  dispatch?: (action: unknown) => void;
  addListener?: (event: string, callback: (...args: any[]) => void) => (() => void) | void;
};

type BeforeRemoveEvent = {
  preventDefault: () => void;
  data: { action: unknown };
};

const backActionsInFlight = new WeakSet<object>();

export const APP_HOME_FALLBACK: NavigationFallback = {
  name: 'MainTabs',
  params: { screen: 'HomeTab' },
};

export const LOGIN_FALLBACK: NavigationFallback = { name: 'Login' };

export function buildStackGestureOptions(
  platform: string,
  isRTL: boolean,
  routeName: string,
  routeParams?: Record<string, unknown>,
) {
  const mandatoryPolicy = routeName === 'PolicyScreen' && routeParams?.requireAccept !== false;
  const intentionallyLocked = routeName === 'ForceChangePassword' || mandatoryPolicy;

  return {
    gestureEnabled: platform === 'ios' && !intentionallyLocked,
    gestureDirection: isRTL ? 'horizontal-inverted' as const : 'horizontal' as const,
    gestureResponseDistance: 90,
  };
}

export function goBackOrFallback(
  navigation: NavigationLike | null | undefined,
  fallback?: NavigationFallback,
) {
  if (!navigation || typeof navigation !== 'object' || backActionsInFlight.has(navigation)) {
    return false;
  }

  let canGoBack = false;
  try {
    canGoBack = navigation.canGoBack?.() === true;
  } catch {
    return false;
  }

  if (canGoBack && typeof navigation.goBack !== 'function') return false;
  if (!canGoBack && (!fallback || typeof navigation.navigate !== 'function')) return false;

  backActionsInFlight.add(navigation);
  let cleanedUp = false;
  const removeListeners: Array<() => void> = [];
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    backActionsInFlight.delete(navigation);
    const listeners = removeListeners.splice(0);
    listeners.forEach((removeListener) => {
      try {
        removeListener();
      } catch {
        // Listener cleanup must not leave the back action locked.
      }
    });
  };

  if (typeof navigation.addListener === 'function') {
    for (const event of ['transitionEnd', 'blur']) {
      if (cleanedUp) break;
      try {
        const removeListener = navigation.addListener(event, cleanup);
        if (typeof removeListener === 'function') {
          if (cleanedUp) {
            try {
              removeListener();
            } catch {
              // The shared cleanup has already released the lock.
            }
          } else {
            removeListeners.push(removeListener);
          }
        }
      } catch {
        // A supported listener can still provide the required cleanup.
      }
    }
  }

  const hasCleanupListener = removeListeners.length > 0;
  if (!hasCleanupListener) cleanup();

  try {
    if (canGoBack) {
      navigation.goBack();
      return true;
    }

    navigation.navigate(fallback!.name, fallback!.params);
    // A no-history fallback can be ignored without emitting a transition event.
    cleanup();
    return true;
  } catch {
    cleanup();
    return false;
  }
}

export type UnsavedChangesConfirmation = {
  stay: () => void;
  discard: () => void;
};

export function createUnsavedChangesCoordinator(
  showConfirmation: (actions: UnsavedChangesConfirmation) => void,
) {
  let confirmationOpen = false;
  let allowNextAction = false;

  return {
    allowNextExit() {
      allowNextAction = true;
      confirmationOpen = false;
    },
    handleBeforeRemove(
      dirty: boolean,
      event: BeforeRemoveEvent,
      dispatch: (action: unknown) => void,
    ) {
      if (!dirty || allowNextAction) {
        allowNextAction = false;
        return false;
      }

      event.preventDefault();
      if (confirmationOpen) return true;
      confirmationOpen = true;

      showConfirmation({
        stay: () => {
          confirmationOpen = false;
        },
        discard: () => {
          confirmationOpen = false;
          allowNextAction = true;
          dispatch(event.data.action);
        },
      });
      return true;
    },
  };
}
