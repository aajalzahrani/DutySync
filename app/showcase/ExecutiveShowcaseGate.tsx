import React from 'react';

import { useAppSession } from '../session/AppSessionContext';
import type { ExecutiveShowcaseFeatureKey } from './executiveShowcaseTypes';
import ExecutiveShowcaseUnavailableScreen from './ExecutiveShowcaseUnavailableScreen';

export function withExecutiveShowcaseFeature(
  Component: React.ComponentType<any>,
  feature: ExecutiveShowcaseFeatureKey,
  title: string,
) {
  return function ExecutiveShowcaseFeatureGate(props: any) {
    const session = useAppSession();
    if (session.isShowcaseActive && session.showcaseConfig?.features?.[feature] !== true) {
      return <ExecutiveShowcaseUnavailableScreen {...props} route={{ ...props.route, params: { ...props.route?.params, showcaseTitle: title } }} />;
    }
    return <Component {...props} />;
  };
}

export function blockedDuringExecutiveShowcase(Component: React.ComponentType<any>, title: string) {
  return function ExecutiveShowcaseSafetyGate(props: any) {
    const session = useAppSession();
    if (session.isShowcaseActive) {
      return <ExecutiveShowcaseUnavailableScreen {...props} route={{ ...props.route, params: { ...props.route?.params, showcaseTitle: title } }} />;
    }
    return <Component {...props} />;
  };
}
