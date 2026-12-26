import React from 'react';
import InternalAnnouncementBanner from './appControl/InternalAnnouncementBanner';
import { useAppSession } from './session/AppSessionContext';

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
  const session = useAppSession();
  if (session.isShowcaseActive) return null;
  return <InternalAnnouncementBanner placement={placement} />;
}
