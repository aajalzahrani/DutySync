import {
  getPathFromState as defaultGetPathFromState,
  getStateFromPath as defaultGetStateFromPath,
} from '@react-navigation/native';

function sanitizePortalNavigationState(state: any): any {
  if (!state || !Array.isArray(state.routes)) {
    return state;
  }

  return {
    ...state,
    routes: state.routes.map((route: any) => {
      const nextRoute = { ...route };

      if (route.state) {
        nextRoute.state =
          sanitizePortalNavigationState(route.state);
      }

      if (
        route.name === 'OperationsPortal' &&
        route.params
      ) {
        const {
          user: _ignoredUser,
          ...safeParams
        } = route.params;

        nextRoute.params =
          Object.keys(safeParams).length > 0
            ? safeParams
            : undefined;
      }

      return nextRoute;
    }),
  };
}

export const portalLinking = {
  prefixes: [] as string[],
  config: {
    screens: {
      Login: 'login',
      PolicyScreen: 'policy',
      OperationsPortal: {
        path: 'portal/:module?',
        parse: { module: (value: string) => value || 'dashboard' },
      },
      EducationalActivities: 'education',
      EducationalActivityDetails: {
        path: 'education/activity/:activityId',
      },
      EducationalActivityManagement: 'education/manage',
      EducationalActivityManagementDetails: {
        path: 'education/manage/:activityId',
      },
      PortalNotFound: '*',
    },
  },
  getStateFromPath(path: string, options: any) {
    // The legacy navigation query parser tolerates malformed percent escapes
    // through a vulnerable decoder. Validate without altering valid URLs and
    // bound work before that parser sees browser-controlled input.
    if (typeof path !== 'string' || path.length > 8192) return undefined;
    try {
      decodeURIComponent(path);
    } catch {
      return undefined;
    }
    return sanitizePortalNavigationState(
      defaultGetStateFromPath(path, options),
    );
  },
  getPathFromState(state: any, options: any) {
    return defaultGetPathFromState(
      sanitizePortalNavigationState(state),
      options,
    );
  },
};
