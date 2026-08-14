import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import {
  canCreateEducationalDraft,
  canManagePublishedEducationalActivity,
  canSeeEducationalManagementEntry,
  normalizeEducationalRole,
} from './educationalActivities/educationalActivityGovernance';
import {
  deleteEducationalActivityDraft,
  loadManagedEducationalActivities,
} from './educationalActivities/educationalActivityService';
import { EducationalActivity } from './educationalActivities/educationalActivityTypes';
import {
  EducationalButton,
  EducationalErrorState,
  EducationalHubSkeleton,
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';
import {
  EducationalManagementActivityCard,
  EducationalManagementEmpty,
  EducationalManagementFilter,
  EducationalManagementFilters,
  EducationalManagementHero,
  educationalManagementFilterMatches,
  managementStyles,
} from './educationalActivities/EducationalManagementUI';

type LoadState = 'loading' | 'refreshing' | 'success' | 'empty' | 'error';

export default function EducationalActivityManagementScreen({ navigation, route }: any) {
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const entrySource = String(route?.params?.entrySource || '');
  const { width } = useWindowDimensions();
  const allowed = appSession.verificationStatus === 'verified'
    && canSeeEducationalManagementEntry(user?.role);
  const canCreate = canCreateEducationalDraft(user?.role);
  const canLoadManagement = canManagePublishedEducationalActivity(user?.role);
  const owner = normalizeEducationalRole(user?.role) === 'owner';
  const [items, setItems] = useState<EducationalActivity[]>([]);
  const itemsRef = useRef<EducationalActivity[]>([]);
  const [filter, setFilter] = useState<EducationalManagementFilter>('all');
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingDraftId, setDeletingDraftId] = useState('');
  const [nextCursor, setNextCursor] = useState<{ cursorUpdatedAtMillis: number; cursorId: string } | null>(null);
  const [error, setError] = useState('');

  const columns = width >= 1180 ? 3 : width >= 760 ? 2 : 1;
  const cardWidth = columns === 1 ? '100%' : columns === 2 ? '48.8%' : '32.4%';
  const visibleItems = useMemo(
    () => items.filter((item) => educationalManagementFilterMatches(filter, item.status)),
    [filter, items],
  );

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
      console.log('Educational management load error:', loadError);
      setError("Educational activities couldn't be loaded. Please try again.");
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
      setError('');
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
      console.log('Educational management load-more error:', loadError);
      setError("More activities couldn't be loaded. Try again.");
    } finally {
      setLoadingMore(false);
    }
  }


  function confirmDeleteDraft(activity: EducationalActivity) {
    if (!owner || activity.status !== 'draft' || deletingDraftId) return;
    Alert.alert(
      'Delete Activity Draft?',
      'This permanently deletes the Draft and its generated Sessions. Published or operational Activities cannot be deleted.',
      [
        { text: 'Keep Draft', style: 'cancel' },
        {
          text: 'Delete Draft',
          style: 'destructive',
          onPress: () => {
            setDeletingDraftId(activity.id);
            void deleteEducationalActivityDraft(activity.id, user)
              .then(() => {
                setItems((current) => {
                  const next = current.filter((item) => item.id !== activity.id);
                  itemsRef.current = next;
                  if (!next.length) setLoadState('empty');
                  return next;
                });
                Alert.alert('Draft deleted', 'The Activity Draft was permanently deleted.');
              })
              .catch((actionError: any) => {
                console.log('Educational Draft delete error:', actionError);
                Alert.alert(
                  'Draft could not be deleted',
                  'The Draft could not be safely deleted in its current server state. Refresh the activity and try again.',
                );
              })
              .finally(() => setDeletingDraftId(''));
          },
        },
      ],
    );
  }

  const backFallback = entrySource === 'profile'
    ? { name: 'MainTabs', params: { screen: 'Profile' } }
    : { name: 'EducationalActivities', params: { user, initialTab: 'available' } };

  return (
    <SafeAreaView style={educationalStyles.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[educationalStyles.scroll, localStyles.scroll]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(true); }} />}
      >
        <View style={localStyles.content}>
          {!isPortalPresentation && <AppHeader
            title="Education"
            subtitle="Learning operations"
            user={user}
            navigation={navigation}
            backFallback={backFallback}
            showBack
          />}

          {!allowed ? (
            <EducationalManagementEmpty
              title="Access restricted"
              detail="Educational activity management is available to authorized learning operations roles."
            />
          ) : !canLoadManagement ? (
            <EducationalManagementEmpty
              title="No management actions available"
              detail="Your current role does not include educational activity management."
            />
          ) : (
            <>
              <EducationalManagementHero
                canCreate={canCreate}
                onCreate={() => navigation.navigate('EducationalActivityEditor', { user })}
              />

              <View style={localStyles.workspaceHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={localStyles.workspaceKicker}>ACTIVITY WORKSPACE</Text>
                  <Text style={localStyles.workspaceTitle}>Manage learning activities</Text>
                </View>
                <View style={localStyles.loadedPill}>
                  <Text style={localStyles.loadedPillValue}>{items.length}</Text>
                  <Text style={localStyles.loadedPillLabel}>loaded</Text>
                </View>
              </View>

              <EducationalManagementFilters active={filter} onChange={setFilter} />

              {loadState === 'loading' ? (
                <EducationalHubSkeleton count={columns === 1 ? 3 : 6} />
              ) : loadState === 'error' ? (
                <EducationalErrorState message={error} onRetry={() => void load(true)} />
              ) : items.length ? (
                <>
                  {!!error && (
                    <View style={localStyles.inlineError} accessibilityLiveRegion="polite">
                      <Text style={localStyles.inlineErrorText}>{error}</Text>
                    </View>
                  )}
                  {visibleItems.length ? (
                    <View style={managementStyles.grid}>
                      {visibleItems.map((item) => (
                        <EducationalManagementActivityCard
                          key={item.id}
                          activity={item}
                          style={{ width: cardWidth as any }}
                          onPress={() => navigation.navigate('EducationalActivityManagementDetails', {
                            user,
                            activityId: item.id,
                            activityPreview: item,
                          })}
                          onEditDraft={owner && item.status === 'draft'
                            ? () => navigation.navigate('EducationalActivityEditor', { user, activityId: item.id })
                            : undefined}
                          onDeleteDraft={owner && item.status === 'draft'
                            ? () => confirmDeleteDraft(item)
                            : undefined}
                          draftActionsEnabled={deletingDraftId !== item.id}
                        />
                      ))}
                    </View>
                  ) : (
                    <EducationalManagementEmpty
                      title={filter === 'drafts' ? 'No drafts in this loaded page' : filter === 'active' ? 'No active activities in this loaded page' : 'No closed activities in this loaded page'}
                      detail={nextCursor
                        ? 'More activities are available. Load the next page to continue checking this status.'
                        : 'There are no activities in this status right now.'}
                    />
                  )}
                </>
              ) : (
                <EducationalManagementEmpty
                  title="No activities yet"
                  detail="Create your first learning activity and manage it from planning through completion."
                  action={canCreate ? 'Create Activity' : undefined}
                  onAction={canCreate ? () => navigation.navigate('EducationalActivityEditor', { user }) : undefined}
                />
              )}

              {!!nextCursor && loadState !== 'loading' && (
                <View style={localStyles.loadMoreWrap}>
                  <EducationalButton
                    title={loadingMore ? 'Loading More...' : 'Load More Activities'}
                    icon="chevron-down-outline"
                    onPress={() => void loadMore()}
                    disabled={loadingMore}
                    loading={loadingMore}
                    secondary
                  />
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16 },
  content: { width: '100%', maxWidth: 1240, alignSelf: 'center' },
  workspaceHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2, marginBottom: 10, paddingHorizontal: 2 },
  workspaceKicker: { color: '#5A4FC4', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  workspaceTitle: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 },
  loadedPill: { minWidth: 62, minHeight: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF', paddingHorizontal: 10 },
  loadedPillValue: { color: colors.text, fontSize: 16, fontWeight: '900' },
  loadedPillLabel: { color: '#5F6C80', fontSize: 10, fontWeight: '800', marginTop: 1 },
  inlineError: { borderRadius: 14, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#FFD7D2', paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12 },
  inlineErrorText: { color: '#B9443A', fontSize: 12.5, fontWeight: '800', lineHeight: 17 },
  loadMoreWrap: { marginTop: 14 },
});
