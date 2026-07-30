import * as Notifications from 'expo-notifications';

import { notificationMatchesCurrentEntity, routeContextEntityId } from './notificationRouting';

let currentRoute = '';
let currentEntityId = '';

export function setForegroundNotificationContext(routeName: string, params?: Record<string, any>) {
  currentRoute = String(routeName || '');
  currentEntityId = routeContextEntityId(params);
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification?.request?.content?.data || {};
    const sameEntity = notificationMatchesCurrentEntity(data, currentRoute, currentEntityId);
    return {
      shouldPlaySound: !sameEntity,
      shouldSetBadge: false,
      shouldShowBanner: !sameEntity,
      shouldShowList: !sameEntity,
    };
  },
});
