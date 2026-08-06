import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from './DutySyncUI';
import { useAppSession } from './session/AppSessionContext';
import {
  canCreateEducationalDraft,
  canManagePublishedEducationalActivity,
  canSeeEducationalManagementEntry,
} from './educationalActivities/educationalActivityGovernance';
import { loadManagedEducationalActivities } from './educationalActivities/educationalActivityService';
import { EducationalActivity } from './educationalActivities/educationalActivityTypes';
import {
  EducationalActivityCard,
  EducationalButton,
  EducationalEmpty,
  EducationalErrorState,
  EducationalLoading,
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';

type LoadState = 'loading' | 'refreshing' | 'success' | 'empty' | 'error';

export default function EducationalActivityManagementScreen({ navigation, route }: any) {
  const appSession = useAppSession();
  const user = appSession.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const allowed = appSession.verificationStatus === 'verified'
    && canSeeEducationalManagementEntry(user?.role);
  const canCreate = canCreateEducationalDraft(user?.role);
  const canLoadManagement = canManagePublishedEducationalActivity(user?.role);
  const [items, setItems] = useState<EducationalActivity[]>([]);
  const itemsRef = useRef<EducationalActivity[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<{ cursorUpdatedAtMillis: number; cursorId: string } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (force = false) => {
    if (!allowed || !canLoadManagement) {
      setLoadState('empty');
      return;
    }
    setLoadState((current) => current === 'success' || current === 'empty' ? 'refreshing' : 'loading');
    try {
      setError('');
      const page = await loadManagedEducationalActivities(user, force, null);
      itemsRef.current = page.activities;
      setItems(page.activities);
      setNextCursor(page.nextCursor);
      setLoadState(page.activities.length ? 'success' : 'empty');
    } catch (loadError: any) {
      setError(loadError.message || 'Activities are unavailable.');
      setLoadState((current) => current === 'refreshing'
        ? (itemsRef.current.length ? 'success' : 'empty')
        : 'error');
    } finally {
      setRefreshing(false);
    }
  }, [allowed, canLoadManagement, user?.employeeId, user?.role]);

  useEffect(() => {
    void load();
    const unsubscribe = navigation.addListener('focus', () => { void load(true); });
    return unsubscribe;
  }, [load, navigation]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await loadManagedEducationalActivities(user, false, nextCursor);
      setItems((current) => {
        const byId = new Map(current.map((item) => [item.id, item]));
        page.activities.forEach((item) => byId.set(item.id, item));
        const next = Array.from(byId.values());
        itemsRef.current = next;
        return next;
      });
      setNextCursor(page.nextCursor);
    } catch (loadError: any) {
      setError(loadError.message || 'More activities are unavailable.');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={educationalStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(true); }} />}
      >
        {!isPortalPresentation && <AppHeader
          title="Educational Activities"
          subtitle="Management"
          user={user}
          navigation={navigation}
          backFallback={{ name: 'EducationalActivities', params: { user, initialTab: 'available' } }}
          showBack
        />}
        {!allowed ? <EducationalEmpty title="Access restricted" /> : !canLoadManagement ? (
          <EducationalEmpty title="No management actions available" />
        ) : (
          <>
            {canCreate && (
              <>
                <EducationalButton title="Create Activity" icon="add" onPress={() => navigation.navigate('EducationalActivityEditor', { user })} />
                <View style={{ height: 14 }} />
              </>
            )}
            {loadState === 'loading' ? <EducationalLoading /> : loadState === 'error' ? (
              <EducationalErrorState message={error} onRetry={() => void load(true)} />
            ) : items.length ? (
              <>
                {!!error && <Text style={educationalStyles.error}>{error}</Text>}
                {items.map((item) => (
              <EducationalActivityCard
                key={item.id}
                activity={item}
                onPress={() => navigation.navigate('EducationalActivityManagementDetails', {
                  user,
                  activityId: item.id,
                  activityPreview: item,
                })}
                footer={<Text style={[educationalStyles.muted, { marginTop: 10 }]}>{item.status.replace(/_/g, ' ')}</Text>}
              />
                ))}
              </>
            ) : <EducationalEmpty title="No activities" />}
            {!!nextCursor && <EducationalButton title={loadingMore ? 'Loading...' : 'Load More'} onPress={() => void loadMore()} disabled={loadingMore} secondary />}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
