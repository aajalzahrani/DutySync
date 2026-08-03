import React from 'react';
import InternalAnnouncementBanner from './appControl/InternalAnnouncementBanner';

type AdPlacement =
  | 'profile'
  | 'dashboard'
  | 'dashboardModal'
  | 'coverageSettings'
  | 'requestsMain'
  | 'requestForm'
  | 'swapInbox'
  | 'default';

export default function DutySyncAdBanner({
  placement = 'default',
}: {
  placement?: AdPlacement;
}) {
  return <InternalAnnouncementBanner placement={placement} />;
}
