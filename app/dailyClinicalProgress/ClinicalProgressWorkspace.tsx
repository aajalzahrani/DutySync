import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';

import Ionicons from '../icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import { colors } from '../theme';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from '../navigation/navigationBackPolicy';
import { useAppSession } from '../session/AppSessionContext';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import {
  decideDailyClinicalEducatorReview,
  deleteDailyClinicalProgress,
  loadDailyClinicalDashboard,
  loadDailyClinicalEducatorRecord,
  loadDailyClinicalProfile,
  searchDailyClinicalProgressTrainees,
} from '../educatorHub/educatorHubService';
import type { OrienteeHubRecord } from '../educatorHub/educatorHubTypes';
import type {
  DailyClinicalDashboardData,
  DailyClinicalProgressEvidence,
  DailyClinicalProgressProfile,
  DailyClinicalQueueItem,
  DailyClinicalProgressRecord,
} from './dailyClinicalProgressTypes';
import DailyClinicalProgressTimeline from './DailyClinicalProgressTimeline';
import DailyClinicalIdentityStrip from './DailyClinicalIdentityStrip';

const DOMAIN = require('../../functions/shared/domain/dailyClinicalProgress');
const MIN_NOTE_CHARACTERS = Number(DOMAIN.MIN_NOTE_CHARACTERS || 50);
const MAX_NOTE_CHARACTERS = Number(DOMAIN.MAX_NOTE_CHARACTERS || 500);

export default function ClinicalProgressWorkspace({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const focused = useIsFocused();
  const session = useAppSession();
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const { width } = useWindowDimensions();
  const compact = width < 430;

  const [dashboard, setDashboard] = useState<DailyClinicalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<OrienteeHubRecord[]>([]);
  const [searched, setSearched] = useState(false);

  const [profile, setProfile] = useState<DailyClinicalProgressProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [review, setReview] = useState<DailyClinicalProgressRecord | null>(null);
  const [reviewCanDelete, setReviewCanDelete] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [queueMonth, setQueueMonth] = useState('');
  const [educatorOnly, setEducatorOnly] = useState(false);
  const queueMatch = (item: { dateKey: string; assignedEducatorEmployeeId: string }) => (!queueMonth || item.dateKey.startsWith(queueMonth)) && (!educatorOnly || !!dashboard?.viewerEmployeeId && item.assignedEducatorEmployeeId === dashboard.viewerEmployeeId);
  const [withPreceptorOpen, setWithPreceptorOpen] = useState(false);
  const [withPreceptorFilter, setWithPreceptorFilter] = useState<'all' | 'awaiting' | 'returned' | 'overdue'>('all');

  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } }, !review);

  useEffect(() => {
    if (!navigation?.addListener) return undefined;
    return navigation.addListener('beforeRemove', (event: any) => {
      if (!review) return;
      event.preventDefault();
      setReview(null);
      setReviewCanDelete(false);
    });
  }, [navigation, review]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !review) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setReview(null);
      setReviewCanDelete(false);
      return true;
    });
    return () => subscription.remove();
  }, [review]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      setDashboard(await loadDailyClinicalDashboard(true));
      setError('');
    } catch (nextError: any) {
      console.log('Daily Progress dashboard load error:', nextError); setError('Could not load Daily Statistics and Evaluation.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (focused) void loadDashboard();
  }, [focused, loadDashboard]);

  async function search() {
    const value = query.trim();
    if (value.length < 2) {
      Alert.alert('Search orientee progress', 'Enter at least 2 characters from the orientee name or employee number.');
      return;
    }
    setSearching(true);
    setSearched(true);
    setProfile(null);
    try {
      const result = await searchDailyClinicalProgressTrainees(value);
      setResults(Array.isArray(result?.items) ? result.items : []);
      setError('');
    } catch (nextError: any) {
      console.log('Daily Progress search error:', nextError); setError('Search is unavailable right now.');
    } finally {
      setSearching(false);
    }
  }

  async function openProfile(directoryId: string) {
    setProfileLoading(true);
    try {
      setProfile(await loadDailyClinicalProfile(directoryId));
      setError('');
    } catch (nextError: any) {
      console.log('Daily Progress profile load error:', nextError); setError('Could not load orientee progress.');
    } finally {
      setProfileLoading(false);
    }
  }

  const [reportLinkOpened, setReportLinkOpened] = useState(false);
  useEffect(() => {
    if (!focused || reportLinkOpened || !route?.params?.openDirectoryId || !route?.params?.openRecordId) return;
    setReportLinkOpened(true);
    void openReview(String(route.params.openDirectoryId), String(route.params.openRecordId));
  }, [focused, reportLinkOpened, route?.params?.openDirectoryId, route?.params?.openRecordId]);

  async function openReview(directoryId: string, recordId: string) {
    setReviewLoading(true);
    try {
      const result = await loadDailyClinicalEducatorRecord(directoryId, recordId);
      setReview(result.record);
      setReviewCanDelete(result.canDelete === true);
      setError('');
    } catch (nextError: any) {
      console.log('Daily Progress review load error:', nextError); setError('Could not load this review.');
    } finally {
      setReviewLoading(false);
    }
  }

  if (reviewLoading && !review) {
    return <SafeAreaView style={ui.screen}><View style={s.center}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /></View></SafeAreaView>;
  }

  if (review) {
    return (
      <EducatorReview
        key={`${review.directoryId}:${review.id}:${review.revision}`}
        record={review}
        readOnly={viewAsPreview || review.status !== 'pending_educator'}
        canDelete={reviewCanDelete && !viewAsPreview}
        onBack={() => { setReview(null); setReviewCanDelete(false); }}
        onDone={async () => {
          setReview(null);
          setReviewCanDelete(false);
          await loadDashboard();
          if (profile) await openProfile(profile.trainee.directoryId);
        }}
      />
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.shell}>
          <LinearGradient colors={['#151A44', '#314B83', '#164B67']} style={s.hero}>
            <View style={s.heroOrbA} /><View style={s.heroOrbB} />
            <View style={s.topRow}>
              <TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })}>
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={s.heroIcon}><Ionicons name="analytics-outline" size={20} color="#FFFFFF" /></View>
            </View>
            <Text style={s.kicker}>CLINICAL INTELLIGENCE</Text>
            <Text style={s.title}>Daily Statistics and Evaluation</Text>
            <Text style={s.subtitle}>Search orientees and review evaluations that need your attention.</Text>
            <View style={s.metrics}>
              <Metric value={dashboard?.summary.pendingTrainer || 0} label="WITH PRECEPTOR" onPress={() => setWithPreceptorOpen((value) => !value)} active={withPreceptorOpen} />
              <View style={s.metricDivider} />
              <Metric value={dashboard?.summary.pendingEducator || 0} label="TO REVIEW" accent />
              <View style={s.metricDivider} />
              <Metric value={dashboard?.summary.finalized || 0} label="COMPLETED" />
            </View>
          </LinearGradient>

          {withPreceptorOpen ? (
            <WithPreceptorPanel
              items={(dashboard?.withPreceptor || []).filter(queueMatch)}
              filter={withPreceptorFilter}
              onFilter={setWithPreceptorFilter}
              onOpen={(item) => void openReview(item.directoryId, item.id)}
            />
          ) : null}

          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={17} color={appearanceColor("#A8473D", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          <PremiumCard>
            <View style={s.cardTitleRow}>
              <View style={s.cardIcon}><Ionicons name="search-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.cardKicker}>ORIENTEE PROGRESS</Text>
                <Text style={s.cardTitle}>Find an orientee</Text>
              </View>
            </View>
            <View style={s.searchRow}>
              <View style={s.searchBox}>
                <Ionicons name="person-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  onSubmitEditing={() => void search()}
                  placeholder="Name or employee number"
                  placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                  style={s.searchInput}
                  returnKeyType="search"
                  autoCapitalize="words"
                />
              </View>
              <TouchableOpacity style={s.searchButton} onPress={() => void search()} disabled={searching}>
                {searching ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="arrow-forward" size={19} color="#FFFFFF" />}
              </TouchableOpacity>
            </View>
            {searched && !searching ? (
              <View style={s.results}>
                {results.map((item) => (
                  <TouchableOpacity key={item.directoryId} style={s.result} onPress={() => void openProfile(item.directoryId)}>
                    <View style={s.avatar}><Text style={s.avatarText}>{initials(item.displayName)}</Text></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={s.resultName}>{item.displayName}</Text>
                      <Text style={s.resultMeta}>{item.orienteeId} · {item.level || 'Orientee'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
                  </TouchableOpacity>
                ))}
                {!results.length ? <Text style={s.emptyInline}>No orientee matched that name or employee number.</Text> : null}
              </View>
            ) : null}
          </PremiumCard>

          {profileLoading ? (
            <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /><Text style={s.loadingText}>Building orientee progress...</Text></View>
          ) : profile ? (
            <ProfileView compact={compact} profile={profile} onOpenRecord={(recordId) => void openReview(profile.trainee.directoryId, recordId)} />
          ) : null}

          <View style={s.sectionHead}>
            <View><Text style={s.sectionKicker}>FINAL APPROVAL</Text><Text style={s.sectionTitle}>Ready for Educator Review</Text></View>
            <TouchableOpacity style={s.refresh} onPress={() => void loadDashboard()}><Ionicons name="refresh-outline" size={17} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
          </View>

          <View style={{flexDirection:'row',flexWrap:'wrap',gap:10,alignItems:'center',paddingVertical:8}}><TouchableOpacity accessibilityRole="button" onPress={()=>setQueueMonth(v=>v?'':new Date(Date.now()+10800000).toISOString().slice(0,7))}><Text style={s.sectionMeta}>{queueMonth || 'All months'} ▾</Text></TouchableOpacity>{queueMonth ? <><TouchableOpacity onPress={()=>setQueueMonth(v=>{const d=new Date(v+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7)})}><Text style={s.sectionMeta}>Previous</Text></TouchableOpacity><TouchableOpacity onPress={()=>setQueueMonth(v=>{const d=new Date(v+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,7)})}><Text style={s.sectionMeta}>Next</Text></TouchableOpacity></> : null}<TouchableOpacity accessibilityRole="button" onPress={()=>setEducatorOnly(v=>!v)}><Text style={s.sectionMeta}>{educatorOnly ? 'My assigned only ✓' : 'All educators'}</Text></TouchableOpacity></View>
          {loading && !dashboard ? (
            <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /></View>
          ) : dashboard?.pendingEducator?.filter(queueMatch).length ? (
            <View style={s.queue}>
              {dashboard.pendingEducator.filter(queueMatch).map((item, index) => (
                <TouchableOpacity key={item.id} style={s.queueCard} onPress={() => void openReview(item.directoryId, item.id)}>
                  <View style={s.queueTopRow}><View style={s.queueIndex}><Text style={s.queueIndexText}>{String(index + 1).padStart(2, '0')}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.queueName}>{item.traineeName}</Text><Text style={s.queueMeta}>{item.trackLabel || item.areaLabel} · {item.dateKey}</Text></View><View style={s.reviewPill}><Text style={s.reviewText}>REVIEW</Text></View></View>
                  <View style={s.queuePeople}>
                    <QueuePerson label="PRECEPTOR" value={item.requiresTrainer ? ([item.trainerName || 'Not recorded', item.trainerEmployeeId ? `ID ${item.trainerEmployeeId}` : ''].filter(Boolean).join(' · ')) : 'Not required'} />
                    <QueuePerson label="ASSIGNED EDUCATOR" value={item.assignedEducatorName || 'Not assigned'} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <EmptyBox title="No final reviews pending" subtitle="Daily Statistics and Evaluation submissions awaiting Educator approval will appear here." />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function QueuePerson({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  return <View style={s.queuePerson}><Text style={s.queuePersonLabel}>{label}</Text><Text style={s.queuePersonValue} numberOfLines={2}>{value}</Text></View>;
}

function ProfileView({ compact, profile, onOpenRecord }: { compact: boolean; profile: DailyClinicalProgressProfile; onOpenRecord: (id: string) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const max = Math.max(5, ...profile.trends.map((point) => point.averageScore));
  return (
    <View style={s.profileBlock}>
      <LinearGradient colors={[appearance.color('#F5F0FF', 'violetSoft'), appearance.color('#EDF7FA', 'infoSoft')]} style={s.profileHero}>
        <View style={s.profileAvatar}><Text style={s.profileAvatarText}>{initials(profile.trainee.displayName)}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={s.profileName}>{profile.trainee.displayName}</Text>
          <Text style={s.profileMeta}>{profile.trainee.orienteeId} · {profile.trainee.level || 'Orientee'}</Text>
          <Text style={s.profileEducator}>Assigned Educator · {profile.trainee.assignedEducatorName || 'Not assigned'}</Text>
        </View>
        <View style={s.completionRing}><Text style={s.completionValue}>{Math.round(profile.completion.completionRate)}%</Text><Text style={s.completionLabel}>COMPLETE</Text></View>
      </LinearGradient>

      <View style={s.profileMetrics}>
        <SmallMetric label="COMPLETED" value={profile.completion.finalized} />
        <SmallMetric label="IN PROGRESS" value={profile.completion.inProgress} />
        <SmallMetric label="RECORDS" value={profile.completion.totalRecords} />
      </View>

      <PremiumCard>
        <Text style={s.cardKicker}>PROGRESS OVER TIME</Text>
        <Text style={s.cardTitle}>Daily evaluation trend</Text>
        {profile.trends.length ? (
          <View style={s.trend}>
            {profile.trends.slice(-12).map((point) => (
              <View key={point.recordId} style={s.trendCol}>
                <View style={s.trendTrack}><View style={[s.trendFill, { height: `${Math.max(8, Math.round((point.averageScore / max) * 100))}%` }]} /></View>
                <Text style={s.trendValue}>{point.averageScore.toFixed(1)}</Text>
                <Text style={s.trendDate}>{point.dateKey.slice(5)}</Text>
              </View>
            ))}
          </View>
        ) : <Text style={s.emptyInline}>Finalized evaluations will build this trend.</Text>}
      </PremiumCard>

      <View style={[s.insightGrid, compact && s.insightGridCompact]}>
        <InsightCard title="Exposure gaps" icon="compass-outline" items={profile.exposureGaps.slice(0, 8)} empty="No evidence-based gaps yet." />
        <InsightCard title="Repeated coaching" icon="repeat-outline" items={profile.repeatedCoachingAreas.slice(0, 8)} empty="No repeated coaching area detected." />
      </View>

      <PremiumCard>
        <Text style={s.cardKicker}>CLINICAL EXPOSURE</Text>
        <Text style={s.cardTitle}>Recorded exposure</Text>
        {profile.exposureTotals.map((item) => (
          <View key={item.id} style={s.evidenceRow}>
            <Text numberOfLines={2} style={s.evidenceLabel}>{item.label}</Text>
            <View style={s.countPill}><Text style={s.countText}>{item.count}</Text></View>
          </View>
        ))}
        {!profile.exposureTotals.length ? <Text style={s.emptyInline}>Finalized records will populate verified exposure.</Text> : null}
      </PremiumCard>

      <PremiumCard>
        <Text style={s.cardKicker}>EVALUATION HISTORY</Text>
        <Text style={s.cardTitle}>Evaluation history</Text>
        {profile.history.map((item) => (
          <TouchableOpacity key={item.id} style={s.historyRow} onPress={() => onOpenRecord(item.id)}>
            <View style={[s.historyDot, item.status === 'finalized' && s.historyDotDone]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.historyTitle}>{item.trackLabel || item.areaLabel} · {item.dateKey}</Text>
              <Text style={s.historyMeta}>{statusLabel(item.status)} · {item.requiresTrainer ? (item.trainerName || 'Preceptor') : 'Direct to Educator'}</Text>
              <Text style={s.historyEducator}>Assigned Educator · {item.assignedEducatorName || 'Not assigned'}</Text>
            </View>
            {item.averageScore > 0 ? <Text style={s.historyScore}>{item.averageScore.toFixed(1)}</Text> : null}
            <Ionicons name="chevron-forward" size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
          </TouchableOpacity>
        ))}
      </PremiumCard>
    </View>
  );
}

function InsightCard({ title, icon, items, empty }: { title: string; icon: string; items: DailyClinicalProgressEvidence[]; empty: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  return (
    <View style={s.insight}>
      <View style={s.insightIcon}><Ionicons name={icon as any} size={18} color={appearanceColor("#6651C7", 'violet')} /></View>
      <Text style={s.insightTitle}>{title}</Text>
      {items.length ? items.map((item) => (
        <View key={item.id} style={s.insightItem}>
          <Text numberOfLines={2} style={s.insightLabel}>{item.label}</Text><Text style={s.insightCount}>{item.count}</Text>
        </View>
      )) : <Text style={s.insightEmpty}>{empty}</Text>}
    </View>
  );
}

function EducatorReview({ record, readOnly, canDelete, onBack, onDone }: { record: DailyClinicalProgressRecord; readOnly: boolean; canDelete: boolean; onBack: () => void; onDone: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const { width } = useWindowDimensions();
  const compact = width < 430;
  const [comment, setComment] = useState(record.educatorComment || '');
  const [reason, setReason] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [qualityRatings, setQualityRatings] = useState<Record<'assignmentQuality' | 'statisticsAccuracy' | 'preceptorComments', 0 | 1 | 2>>({ assignmentQuality: 0, statisticsAccuracy: 0, preceptorComments: 0 });
  const [qualityFeedback, setQualityFeedback] = useState('');
  const [lateDecision, setLateDecision] = useState<'' | 'justified' | 'unjustified'>('');
  const [lateComment, setLateComment] = useState('');
  const [lateClassification, setLateClassification] = useState<'' | 'technical_missed' | 'missed'>('');
  const requiresLateReview = !readOnly && record.requiresTrainer && record.preceptorAutoProcessed === true;
  const lateComplete = !requiresLateReview || (!!lateDecision && (lateDecision !== 'unjustified' || !!lateClassification) && lateComment.trim().length <= 500);
  const qualityNeedsFeedback = Object.values(qualityRatings).includes(1);
  const qualityComplete = Object.values(qualityRatings).every((value) => value === 1 || value === 2) && (!qualityNeedsFeedback || qualityFeedback.trim().length > 0) && qualityFeedback.trim().length <= 500;
  const template = useMemo(() => DOMAIN.getDailyClinicalTemplate(record.area, record.trackId), [record.area, record.trackId]);
  const direct = !record.requiresTrainer;
  const [directStatistics, setDirectStatistics] = useState<Record<string, number>>(() => ({ ...(record.statistics || {}), ...(record.educatorVerifiedStatistics || {}) }));
  const [directRatings, setDirectRatings] = useState<Record<string, string>>(() => ({ ...(record.educatorRatings || {}) }));
  const [directCriterionComments, setDirectCriterionComments] = useState<Record<string, string>>(() => ({ ...(record.educatorCriterionComments || {}) }));
  const values = { ...(record.statistics || {}), ...(record.trainerVerifiedStatistics || {}) };
  const displayArea = record.trackLabel || (record.area === 'ambulatory' ? 'Ambulatory' : record.area === 'gc' ? 'General Care' : 'Critical Care');
  const clinicalItems = (template?.sections || []).flatMap((section: any) => section.items || []).filter((field: any) => Object.prototype.hasOwnProperty.call(values || {}, field.id));
  const educationItems = DOMAIN.COMMON_EDUCATION_ITEMS.filter((field: any) => Object.prototype.hasOwnProperty.call(record.education || {}, field.id));
  const changedClinicalItems = clinicalItems.filter((field: any) => Object.prototype.hasOwnProperty.call(record.trainerVerifiedStatistics || {}, field.id) && Number(record.trainerVerifiedStatistics?.[field.id] || 0) !== Number(record.statistics?.[field.id] || 0));
  const commentLength = comment.trim().length;
  const commentInvalid = commentLength > MAX_NOTE_CHARACTERS;
  const directLowCommentsComplete = !direct || DOMAIN.EVALUATION_DOMAINS.every((domain: any) => !['below_average','unacceptable'].includes(directRatings[domain.id]) || String(directCriterionComments[domain.id] || '').trim().length >= MIN_NOTE_CHARACTERS);

  async function decide(decision: 'approve' | 'return') {
    if (readOnly || submitting) return;
    if (decision === 'approve' && commentInvalid) { Alert.alert('Educator comment', `Keep the optional Educator comment within ${MAX_NOTE_CHARACTERS} characters.`); return; }
    if (decision === 'approve' && direct && !directLowCommentsComplete) { Alert.alert('Coaching comment', `Below Average and Unacceptable ratings require at least ${MIN_NOTE_CHARACTERS} characters.`); return; }
    if (decision === 'approve' && !direct && !qualityComplete) { Alert.alert('Preceptor Quality Review', 'Rate each item with one or two stars. Add feedback for any one-star rating.'); return; }
    if (decision === 'approve' && requiresLateReview && !lateComplete) { Alert.alert('Late Preceptor Processing', 'Choose Justified or Unjustified. If Unjustified, select the missed evaluation category.'); return; }
    if (decision === 'return' && (reason.trim().length < MIN_NOTE_CHARACTERS || reason.trim().length > MAX_NOTE_CHARACTERS)) { Alert.alert('Return reason', `Enter ${MIN_NOTE_CHARACTERS}–${MAX_NOTE_CHARACTERS} characters.`); return; }
    setSubmitting(true);
    try {
      await decideDailyClinicalEducatorReview({ directoryId: record.directoryId, recordId: record.id, decision, ...(decision === 'approve' ? { educatorComment: comment } : {}), reason, expectedRevision: record.revision, ...(direct ? { verifiedStatistics: directStatistics, ratings: directRatings, criterionComments: directCriterionComments } : {}), ...(decision === 'approve' && !direct ? { preceptorQuality: { assignmentQuality: qualityRatings.assignmentQuality, statisticsAccuracy: qualityRatings.statisticsAccuracy, preceptorComments: qualityRatings.preceptorComments, feedback: qualityFeedback.trim() }, ...(requiresLateReview ? { latePreceptorProcessing: { decision: lateDecision, comment: lateComment.trim(), ...(lateDecision === 'unjustified' ? { classification: lateClassification } : {}) } } : {}) } : {}) } as any);
      const returnedCopy = direct ? 'Returned to Orientee.' : 'Returned to Preceptor.';
      Alert.alert(decision === 'approve' ? 'Finalized' : 'Returned', decision === 'approve' ? 'Daily Statistics and Evaluation is finalized.' : returnedCopy, [{ text: 'OK', onPress: onDone }]);
    } catch (nextError: any) { console.log('Educator Daily Progress action error:', nextError); Alert.alert('Could not complete review', 'Please try again.'); }
    finally { setSubmitting(false); }
  }

  async function runDelete() {
    const cleanReason = deleteReason.trim();
    if (!canDelete || submitting) return;
    if (cleanReason.length < 10 || cleanReason.length > MAX_NOTE_CHARACTERS) { Alert.alert('Delete reason', `Enter 10–${MAX_NOTE_CHARACTERS} characters.`); return; }
    Alert.alert('Delete Daily Progress?', 'This will permanently remove this Daily Progress from the app. This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setSubmitting(true);
        try { await deleteDailyClinicalProgress({ directoryId: record.directoryId, recordId: record.id, reason: cleanReason, expectedRevision: record.revision }); Alert.alert('Deleted', 'Daily Progress was deleted.', [{ text: 'OK', onPress: onDone }]); }
        catch (deleteError: any) { console.log('Daily Progress delete error:', deleteError); Alert.alert('Could not delete', 'Please try again.'); }
        finally { setSubmitting(false); }
      } },
    ]);
  }

  return <SafeAreaView style={ui.screen} edges={['top','bottom']}><ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}><View style={s.shell}>
    <LinearGradient colors={direct ? ['#173C51','#176A72','#2D7658'] : ['#1A2452','#465B92','#34466F']} style={s.reviewHero}><View style={s.reviewHeroTop}><TouchableOpacity style={s.back} onPress={onBack}><Ionicons name="chevron-back" size={20} color="#FFFFFF"/></TouchableOpacity><View style={s.routePill}><Ionicons name="lock-closed-outline" size={13} color="#FFFFFF"/><Text style={s.routePillText}>EDUCATOR REVIEW</Text></View></View><Text style={s.kicker}>EDUCATOR FINAL REVIEW</Text><Text style={s.title}>{record.traineeName}</Text><Text style={s.subtitle}>{displayArea} · {record.dateKey}</Text></LinearGradient>

    <PremiumCard><Text style={s.cardKicker}>REVIEW TEAM</Text><Text style={s.cardTitle}>People on this entry</Text><DailyClinicalIdentityStrip orienteeName={record.traineeName||'Orientee'} preceptorName={record.trainerName||''} preceptorEmployeeId={record.trainerEmployeeId} assignedEducatorName={record.assignedEducatorName||''} requiresTrainer={record.requiresTrainer}/></PremiumCard>

    <PremiumCard><Text style={s.cardKicker}>ORIENTEE SUBMISSION</Text><Text style={s.cardTitle}>{direct ? 'Verify clinical activity' : 'Clinical Summary'}</Text>
    {Number(record.firstTraineeSubmittedAtMs || 0) > 0 ? <Text style={s.identityNote}>First submitted · {new Date(record.firstTraineeSubmittedAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}</Text> : null}
    {Number(record.lastTraineeResubmittedAtMs || 0) > 0 ? <Text style={s.identityNote}>Last resubmitted · {new Date(record.lastTraineeResubmittedAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}</Text> : null}
    {Number(record.traineeSubmissionDueAtMs || 0) > 0 ? <Text style={s.identityNote}>Shift due · {new Date(record.traineeSubmissionDueAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}</Text> : null}
    {record.lateEntryVerified && record.lateEntry ? <Text style={s.identityNote}>Late Entry · First submission was after the original shift ended</Text> : null}
    {direct?<Text style={s.identityNote}>For this placement, the Educator completes the Preceptor verification and evaluation before final approval.</Text>:null}<View style={s.snapshotGrid}>{clinicalItems.map((field:any)=>direct?<View key={field.id} style={s.directVerifyCard}><Text numberOfLines={2} style={s.snapshotLabel}>{field.label}</Text><View style={s.directVerifyRow}><TouchableOpacity style={s.stepMini} onPress={()=>setDirectStatistics((v)=>({...v,[field.id]:Math.max(0,Number(v[field.id]||0)-1)}))} disabled={readOnly}><Ionicons name="remove" size={15} color={appearanceColor("#6651C7", 'violet')}/></TouchableOpacity><TextInput value={String(Number(directStatistics[field.id] ?? record.statistics?.[field.id] ?? 0))} onChangeText={(text)=>setDirectStatistics((v)=>{const cleaned=field.unit==='count'||!field.unit?text.replace(/[^0-9]/g,''):text.replace(/[^0-9.]/g,''); const parsed=Number(cleaned||0); const normalized=field.unit==='count'||!field.unit?Math.round(parsed):Math.round(parsed*10)/10; return {...v,[field.id]:Math.max(0,normalized)};})} editable={!readOnly} keyboardType={field.unit==='count'||!field.unit?'number-pad':'decimal-pad'} style={s.directVerifyInput}/><TouchableOpacity style={s.stepMini} onPress={()=>setDirectStatistics((v)=>({...v,[field.id]:Number(v[field.id] ?? record.statistics?.[field.id] ?? 0)+1}))} disabled={readOnly}><Ionicons name="add" size={15} color={appearanceColor("#6651C7", 'violet')}/></TouchableOpacity></View><Text style={s.reportedHint}>Orientee reported {Number(record.statistics?.[field.id]||0)}</Text></View>:<View key={field.id} style={s.snapshot}><Text style={s.snapshotValue}>{Number(values?.[field.id]||0)}</Text><Text numberOfLines={3} style={s.snapshotLabel}>{field.label}</Text></View>)}{educationItems.map((field:any)=><View key={field.id} style={s.snapshot}><Text style={s.snapshotValue}>{Number(record.education?.[field.id]||0)}</Text><Text numberOfLines={3} style={s.snapshotLabel}>{field.label}</Text></View>)}</View>{!clinicalItems.length&&!educationItems.length?<Text style={s.emptyInline}>No clinical counters were recorded.</Text>:null}{!direct&&changedClinicalItems.length?<View style={s.adjustmentsBox}><View style={s.adjustmentsHead}><Ionicons name="git-compare-outline" size={16} color={appearanceColor("#6651C7", 'violet')}/><Text style={s.adjustmentsTitle}>{changedClinicalItems.length} PRECEPTOR {changedClinicalItems.length===1?'ADJUSTMENT':'ADJUSTMENTS'}</Text></View>{changedClinicalItems.map((field:any)=><View key={field.id} style={s.adjustmentRow}><Text numberOfLines={2} style={s.adjustmentLabel}>{field.label}</Text><Text style={s.adjustmentValues}>{Number(record.statistics?.[field.id]||0)} → {Number(record.trainerVerifiedStatistics?.[field.id]||0)}</Text></View>)}</View>:null}<View style={s.satisfactionReadOnly}><Text style={s.satisfactionReadOnlyLabel}>SHIFT SATISFACTION</Text><Text style={s.satisfactionReadOnlyValue}>{record.shiftSatisfaction || '—'} / 5</Text></View></PremiumCard>
    <PremiumCard><Text style={s.cardKicker}>ORIENTEE COMMENT</Text><Text style={record.traineeReflection?s.readOnlyNote:s.emptyInline}>{record.traineeReflection||'No Orientee Comment recorded.'}</Text></PremiumCard>

    <PremiumCard><Text style={s.cardKicker}>{direct ? 'EDUCATOR CLINICAL EVALUATION · OPTIONAL' : 'PRECEPTOR REVIEW'}</Text><Text style={s.cardTitle}>{direct ? 'Add clinical insight when it helps' : (record.trainerName || 'Preceptor')}</Text>{direct?<><View style={s.optionalEvaluationCallout}><View style={s.optionalEvaluationIcon}><Ionicons name="sparkles-outline" size={17} color={appearanceColor("#17677A", 'info')}/></View><View style={{flex:1,minWidth:0}}><Text style={s.optionalEvaluationTitle}>Optional clinical evaluation</Text><Text style={s.optionalEvaluationText}>Rate only the criteria you observed. Unrated criteria stay N/A and are excluded from trends. A coaching comment is required only when a selected rating is Below Average or Unacceptable.</Text></View></View>{DOMAIN.EVALUATION_DOMAINS.map((domain:any)=>{const rating=directRatings[domain.id]||''; const low=['below_average','unacceptable'].includes(rating); const clearRating=()=>{setDirectRatings((current)=>{const next={...current}; delete next[domain.id]; return next;}); setDirectCriterionComments((current)=>{const next={...current}; delete next[domain.id]; return next;});}; return <View key={domain.id} style={s.ratingBlock}><View style={s.optionalRatingHeader}><View style={{flex:1,minWidth:0}}><Text style={s.numberLabel}>{domain.label}</Text><Text style={s.sectionMeta}>{domain.description}</Text></View><TouchableOpacity disabled={readOnly||!rating} style={[s.naPill,!rating&&s.naPillActive]} onPress={clearRating} activeOpacity={0.82}><Text style={[s.naPillText,!rating&&s.naPillTextActive]}>N/A</Text></TouchableOpacity></View><View style={s.ratingChoices}>{DOMAIN.PERFORMANCE_RATINGS.map((option:string)=><TouchableOpacity key={option} disabled={readOnly} style={[s.ratingChoice,rating===option&&s.ratingChoiceOn]} onPress={()=>{if(rating===option){clearRating();return;} setDirectRatings((v)=>({...v,[domain.id]:option}));}}><Text style={[s.ratingChoiceText,rating===option&&s.ratingChoiceTextOn]}>{DOMAIN.RATING_LABELS[option]}</Text></TouchableOpacity>)}</View>{low?<CountedTextArea value={directCriterionComments[domain.id]||''} onChangeText={(value)=>setDirectCriterionComments((v)=>({...v,[domain.id]:value}))} editable={!readOnly} placeholder={`Required coaching comment for ${domain.label}...`} compact requiredMin={MIN_NOTE_CHARACTERS}/>:null}</View>;})}</>:<>{DOMAIN.EVALUATION_DOMAINS.map((domain:any)=>{const rating=record.trainerRatings?.[domain.id]; const criterionComment=record.trainerCriterionComments?.[domain.id]; return <View key={domain.id} style={s.educatorReadRating}><View style={{flex:1,minWidth:0}}><Text style={s.numberLabel}>{domain.label}</Text><Text style={s.sectionMeta}>{domain.description}</Text>{criterionComment?<View style={s.criterionReadComment}><Text style={s.criterionReadLabel}>ITEM COMMENT</Text><Text style={s.criterionReadText}>{criterionComment}</Text></View>:null}</View><View style={s.trainerRatingPill}><Text style={s.trainerRatingText}>{rating ? DOMAIN.RATING_LABELS[rating] : 'NOT RATED'}</Text></View></View>;})}{record.preceptorComment?<Callout label="Preceptor Comment" value={record.preceptorComment}/>:null}{record.assignment?<Callout label="Assignment" value={record.assignment}/>:null}</>}</PremiumCard>

    {!direct && !readOnly ? <PremiumCard>
      <View style={s.qualityHeader}>
        <View style={s.qualityHeaderCopy}>
          <Text style={s.cardKicker}>FINAL APPROVAL</Text>
          <Text style={s.cardTitle}>Preceptor Quality Review</Text>
        </View>
        <LinearGradient colors={[appearance.color('#E8E3FF', 'violetSoft'), appearance.color('#F7F4FF', 'elevated')]} style={s.qualityHeaderMark}>
          <Ionicons name="sparkles-outline" size={21} color={appearance.color('#6651C7', 'violet')} />
        </LinearGradient>
      </View>
      {([
        ['assignmentQuality', 'Assignment Justification'],
        ['statisticsAccuracy', 'Statistics Accuracy'],
        ['preceptorComments', 'Preceptor Comments'],
      ] as const).map(([field, label]) => {
        const negative = field === 'statisticsAccuracy' ? 'Invalid' : 'Unjustified';
        const positive = field === 'statisticsAccuracy' ? 'Valid' : 'Justified';
        const currentRating = qualityRatings[field];
        return <View key={field} style={s.qualityCriterion}>
          <View style={s.qualityCriterionHeading}>
            <Text style={s.qualityLabel}>{label}</Text>
            {currentRating ? <View style={[s.qualityStatusPill, currentRating === 1 ? s.qualityStatusWarning : s.qualityStatusSuccess]}>
              <Ionicons name={currentRating === 1 ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={12} color={currentRating === 1 ? appearanceColor('#9A633D', 'warning') : appearanceColor('#276D62', 'success')} />
              <Text style={[s.qualityStatusText, currentRating === 1 ? s.qualityStatusWarningText : s.qualityStatusSuccessText]}>
                {currentRating === 1 ? negative : positive}
              </Text>
            </View> : null}
          </View>
          <View style={s.qualityOptions}>
            {([1, 2] as const).map((score) => {
              const selected = currentRating === score;
              const outcome = score === 1 ? negative : positive;
              return <TouchableOpacity key={score} style={[s.qualityStarButton, selected && s.qualityStarSelected]}
                onPress={() => setQualityRatings((current) => ({ ...current, [field]: score }))}
                activeOpacity={0.86} accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${label}: ${score === 1 ? 'one star' : 'two stars'}, ${outcome}`}>
                <LinearGradient colors={selected ? ['#7860D5', '#5845AB'] : [appearance.color('#FCFBFF', 'surface'), appearance.color('#F3F0FF', 'violetSoft')]} style={s.qualityStarSurface}>
                  <View style={s.qualityStarRow}>
                    <View style={s.qualityStarIcons}>
                      <Ionicons name="star" size={18} color={selected ? '#F6D996' : appearance.color('#AB853A', 'warning')} />
                      {score === 2 ? <Ionicons name="star" size={18} color={selected ? '#F6D996' : appearance.color('#AB853A', 'warning')} /> : null}
                    </View>
                    <Text style={[s.qualityStarText, selected && s.qualityStarTextSelected]}>{score}/2</Text>
                  </View>
                  <Text style={[s.qualityVerdict, selected && s.qualityVerdictSelected]}>{outcome}</Text>
                </LinearGradient>
              </TouchableOpacity>;
            })}
          </View>
        </View>;
      })}
      {qualityNeedsFeedback ? <View style={s.qualityFeedback}>
        <Text style={s.qualityLabel}>Improvement Feedback · Required</Text>
        <TextInput multiline textAlignVertical="top" style={[s.textArea, s.textAreaCompact]}
          value={qualityFeedback} onChangeText={setQualityFeedback} maxLength={500}
          placeholder="What can the Preceptor improve?" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} />
        <Text style={s.charCount}>{qualityFeedback.trim().length}/500</Text>
      </View> : null}
      {requiresLateReview ? <View style={s.qualityLateSection}>
        <View style={s.qualityLateHeader}>
          <LinearGradient colors={[appearance.color('#EBE7FF', 'violetSoft'), appearance.color('#F8F6FF', 'elevated')]} style={s.qualityLateIcon}>
            <Ionicons name="time-outline" size={19} color={appearance.color('#6651C7', 'violet')} />
          </LinearGradient>
          <View style={s.qualityLateTitleBlock}>
            <Text style={s.qualityLateTitle}>Late Preceptor Processing</Text>
            <Text style={s.qualityLateSubtitle}>Preceptor review passed the 48-hour deadline.</Text>
          </View>
        </View>
        <View style={s.qualityLateChoices}>
          {(['justified', 'unjustified'] as const).map((choice) => {
            const selected = lateDecision === choice;
            return <TouchableOpacity key={choice}
              style={[s.qualityLateChoice, selected && s.qualityLateChoiceSelected]}
              onPress={() => { setLateDecision(choice); setLateClassification(''); }} activeOpacity={0.86} accessibilityRole="button"
              accessibilityState={{ selected }} accessibilityLabel={choice === 'justified' ? 'Justified' : 'Unjustified'}>
              <Ionicons name={choice === 'justified' ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={18}
                color={selected ? appearanceColor('#6651C7', 'violet') : appearanceColor('#8D849B', 'secondary')} />
              <Text style={[s.qualityLateChoiceText, selected && s.qualityLateChoiceTextSelected]}>
                {choice === 'justified' ? 'Justified' : 'Unjustified'}
              </Text>
            </TouchableOpacity>;
          })}
        </View>
        {lateDecision === 'unjustified' ? <>
          <Text style={s.qualityLabel}>Missed evaluation category</Text>
          <View style={s.qualityLateChoices}>{(['technical_missed', 'missed'] as const).map((choice) => {
            const selected = lateClassification === choice;
            return <TouchableOpacity key={choice} style={[s.qualityLateChoice, selected && s.qualityLateChoiceSelected]} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setLateClassification(choice)}>
              <Ionicons name={selected ? 'checkmark-circle-outline' : 'ellipse-outline'} size={17} color={appearanceColor('#6651C7', 'violet')} />
              <Text style={[s.qualityLateChoiceText, selected && s.qualityLateChoiceTextSelected]}>{choice === 'technical_missed' ? 'Technical Missed' : 'Missed'}</Text>
            </TouchableOpacity>;
          })}</View>
          <Text style={s.qualityLateSubtitle}>Recorded for monitoring only. No points are deducted.</Text>
        </> : null}
        <Text style={s.qualityLabel}>Comment · Optional</Text>
        <TextInput multiline textAlignVertical="top" style={[s.textArea, s.textAreaCompact, s.qualityLateInput]}
          value={lateComment} onChangeText={setLateComment} maxLength={500}
          placeholder="Explain the decision..." placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} />
        <Text style={s.charCount}>{lateComment.trim().length}/500</Text>
      </View> : null}
    </PremiumCard> : null}

    <PremiumCard><Text style={s.cardKicker}>EDUCATOR COMMENT · OPTIONAL</Text><Text style={s.cardTitle}>Optional coaching note</Text><CountedTextArea value={comment} onChangeText={setComment} editable={!readOnly} placeholder="Add a coaching note if it adds value..." requiredMin={0}/></PremiumCard>
    <View style={s.returnPanel}><Text style={s.cardKicker}>{direct?'RETURN TO ORIENTEE':'RETURN TO PRECEPTOR'}</Text><Text style={s.cardTitle}>Needs correction?</Text><CountedTextArea value={reason} onChangeText={setReason} editable={!readOnly} placeholder={direct?'Reason for returning to Orientee...':'Reason for returning to Preceptor...'} compact requiredMin={MIN_NOTE_CHARACTERS}/></View>
    <View style={[s.decisionRow,compact&&s.decisionRowCompact,readOnly&&{opacity:.55}]}><TouchableOpacity style={[s.returnButton,(reason.trim().length<MIN_NOTE_CHARACTERS||reason.trim().length>MAX_NOTE_CHARACTERS)&&{opacity:.55}]} disabled={submitting||readOnly||reason.trim().length<MIN_NOTE_CHARACTERS||reason.trim().length>MAX_NOTE_CHARACTERS} onPress={()=>void decide('return')}><Ionicons name="return-down-back-outline" size={17} color={appearanceColor("#B65B47", 'warning')}/><Text style={s.returnButtonText}>{direct?'Return to Orientee':'Return to Preceptor'}</Text></TouchableOpacity><TouchableOpacity style={[s.finalButton,(commentInvalid||!directLowCommentsComplete||(!direct&&(!qualityComplete||!lateComplete)))&&{opacity:.55}]} disabled={submitting||readOnly||commentInvalid||!directLowCommentsComplete||(!direct&&(!qualityComplete||!lateComplete))} onPress={()=>void decide('approve')}>{submitting?<ActivityIndicator color="#FFFFFF" size="small"/>:<Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF"/>}<Text style={s.finalButtonText}>{submitting?'Saving...':'Approve'}</Text></TouchableOpacity></View>

    <DailyClinicalProgressTimeline timeline={record.timeline} title="Daily Progress history" />

    {canDelete ? <PremiumCard style={s.deleteCard}><TouchableOpacity style={s.deleteToggle} onPress={()=>setDeleteOpen((v)=>!v)}><View style={s.deleteIcon}><Ionicons name="trash-outline" size={18} color={appearanceColor("#A8473D", 'danger')}/></View><View style={{flex:1}}><Text style={s.deleteKicker}>DELETE DAILY PROGRESS</Text><Text style={s.deleteTitle}>Delete Daily Progress</Text><Text style={s.deleteCopy}>Use this only when the entry should be removed permanently.</Text></View><Ionicons name={deleteOpen?'chevron-up':'chevron-down'} size={18} color={appearanceColor("#A8473D", 'danger')}/></TouchableOpacity>{deleteOpen?<View style={s.deleteBody}><CountedTextArea value={deleteReason} onChangeText={setDeleteReason} placeholder="Reason for deletion (minimum 10 characters)..." compact/><TouchableOpacity style={[s.deleteButton,(deleteReason.trim().length<10||deleteReason.trim().length>MAX_NOTE_CHARACTERS||submitting)&&{opacity:.55}]} disabled={submitting||deleteReason.trim().length<10||deleteReason.trim().length>MAX_NOTE_CHARACTERS} onPress={()=>void runDelete()}><Ionicons name="trash-outline" size={16} color="#FFFFFF"/><Text style={s.deleteButtonText}>Delete Daily Progress</Text></TouchableOpacity></View>:null}</PremiumCard>:null}
  </View></ScrollView></SafeAreaView>;
}

function CountedTextArea({ value, onChangeText, placeholder, compact, editable = true, requiredMin = 0 }: { value: string; onChangeText: (value: string) => void; placeholder: string; compact?: boolean; editable?: boolean; requiredMin?: number }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const count = value.trim().length;
  return (
    <View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
        multiline
        textAlignVertical="top"
        editable={editable}
        maxLength={MAX_NOTE_CHARACTERS}
        style={[s.textArea, compact && s.textAreaCompact]}
      />
      <Text style={[s.charCount, ((requiredMin > 0 && count < requiredMin) || count > MAX_NOTE_CHARACTERS) && s.charCountNeeded]}>{`${count.toLocaleString()} / ${MAX_NOTE_CHARACTERS.toLocaleString()}${requiredMin > 0 ? ` · minimum ${requiredMin}` : ''}`}</Text>
    </View>
  );
}

function Callout({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  return <View style={s.callout}><Text style={s.calloutLabel}>{label}</Text><Text style={s.calloutValue}>{value}</Text></View>;
}

function WithPreceptorPanel({ items, filter, onFilter, onOpen }: { items: DailyClinicalQueueItem[]; filter: 'all'|'awaiting'|'returned'|'overdue'; onFilter: (value: 'all'|'awaiting'|'returned'|'overdue') => void; onOpen: (item: DailyClinicalQueueItem) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const now = Date.now();
  const filtered = items.filter((item) => filter === 'all' || (filter === 'awaiting' && item.status === 'pending_trainer') || (filter === 'returned' && item.status === 'returned_to_trainer') || (filter === 'overdue' && item.actionDueAtMs > 0 && item.actionDueAtMs <= now));
  return <View style={s.preceptorPanel}><View style={s.preceptorPanelHead}><View><Text style={s.preceptorPanelKicker}>LIVE REVIEWS</Text><Text style={s.preceptorPanelTitle}>With Preceptor · {items.length}</Text></View><View style={s.livePill}><View style={s.liveDot}/><Text style={s.liveText}>LIVE</Text></View></View><View style={s.filterRow}>{(['all','awaiting','returned','overdue'] as const).map((value)=><TouchableOpacity key={value} onPress={()=>onFilter(value)} style={[s.filterChip,filter===value&&s.filterChipOn]}><Text style={[s.filterChipText,filter===value&&s.filterChipTextOn]}>{value.toUpperCase()}</Text></TouchableOpacity>)}</View>{filtered.length?<View style={s.preceptorList}>{filtered.map((item,index)=>{const overdue=item.actionDueAtMs>0&&item.actionDueAtMs<=now; return <TouchableOpacity key={`${item.directoryId}:${item.id}`} style={s.preceptorItem} onPress={()=>onOpen(item)}><View style={s.preceptorIndex}><Text style={s.preceptorIndexText}>{String(index+1).padStart(2,'0')}</Text></View><View style={{flex:1,minWidth:0}}><View style={s.preceptorNameRow}><Text numberOfLines={1} style={s.preceptorName}>{item.traineeName}</Text>{overdue?<View style={s.overduePill}><Text style={s.overdueText}>OVERDUE</Text></View>:null}</View><Text style={s.preceptorMeta}>{item.trackLabel||item.areaLabel} · {item.dateKey}</Text><Text style={s.preceptorOwner}>Preceptor: {item.trainerName||'Assignment issue'}</Text><Text style={[s.preceptorAge,overdue&&s.preceptorAgeOverdue]}>{item.status==='returned_to_trainer'?'Returned to Preceptor':'Awaiting Preceptor Review'} · {elapsedWorkflow(item.updatedAtMs)}</Text></View><Ionicons name="chevron-forward" size={18} color={appearanceColor("#9AA1AD", 'disabledText')}/></TouchableOpacity>;})}</View>:<EmptyBox title="No matching records" subtitle="No Daily Statistics match this filter."/>}</View>;
}

function elapsedWorkflow(atMs: number) {
  const delta = Math.max(0, Date.now() - Number(atMs || 0));
  const hours = Math.floor(delta / 3600000);
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h since last update`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h since last update`;
}

function Metric({ value, label, accent, onPress, active }: { value: number; label: string; accent?: boolean; onPress?: () => void; active?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  const content = <><Text style={[s.metricValue, accent && s.metricAccent]}>{value}</Text><Text style={s.metricLabel}>{label}</Text>{onPress?<Ionicons name={active?'chevron-up':'chevron-down'} size={12} color="rgba(255,255,255,.72)"/>:null}</>;
  return onPress ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} style={[s.metric,active&&s.metricActive]} onPress={onPress}>{content}</TouchableOpacity> : <View style={s.metric}>{content}</View>;
}

function SmallMetric({ value, label }: { value: number; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalWorkspace);
  const s = appearance.styles;
  return <View style={s.smallMetric}><Text style={s.smallValue}>{value}</Text><Text style={s.smallLabel}>{label}</Text></View>;
}

function initials(name: string) {
  const parts = String(name || 'T').trim().split(/\s+/);
  return `${parts[0]?.[0] || 'T'}${parts.length > 1 ? parts[parts.length - 1]?.[0] || '' : ''}`.toUpperCase();
}

function statusLabel(value: string) {
  return ({
    draft: 'Draft',
    returned_to_trainee: 'Returned to orientee',
    pending_trainer: 'With preceptor',
    returned_to_trainer: 'Returned to preceptor',
    pending_educator: 'Educator review',
    finalized: 'Finalized',
  } as Record<string, string>)[value] || value;
}

function findField(area: string, trackId: string, id: string) {
  const template = DOMAIN.getDailyClinicalTemplate(area, trackId);
  return template?.sections?.flatMap((section: any) => section.items).find((field: any) => field.id === id);
}

function prettyRating(value: string) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

const baseReviewedStyles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 },
  shell: { width: '100%', maxWidth: 900, alignSelf: 'center' },
  hero: { borderRadius: 31, padding: 18, overflow: 'hidden', marginBottom: 13, minHeight: 255 },
  heroOrbA: { position: 'absolute', width: 240, height: 240, borderRadius: 120, right: -86, top: -118, backgroundColor: 'rgba(142,177,225,.13)' },
  heroOrbB: { position: 'absolute', width: 170, height: 170, borderRadius: 85, left: -70, bottom: -105, backgroundColor: 'rgba(74,188,171,.10)' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between' },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.11)', alignItems: 'center', justifyContent: 'center' },
  heroIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.11)', alignItems: 'center', justifyContent: 'center' },
  kicker: { color: '#C8D5F4', fontSize: 10, fontWeight: '900', letterSpacing: 1, marginTop: 14 },
  title: { color: '#FFFFFF', fontSize: 28, lineHeight: 33, fontWeight: '900', marginTop: 3 },
  subtitle: { color: 'rgba(255,255,255,.70)', fontSize: 11.3, lineHeight: 17, fontWeight: '700', marginTop: 4, maxWidth: 650 },
  metrics: { flexDirection: 'row', borderRadius: 20, backgroundColor: 'rgba(255,255,255,.08)', marginTop: 17, minHeight: 68 },
  metric: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  metricDivider: { width: 1, marginVertical: 14, backgroundColor: 'rgba(255,255,255,.10)' },
  metricValue: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  metricAccent: { color: '#FFB19F' },
  metricLabel: { color: 'rgba(255,255,255,.58)', fontSize: 9, fontWeight: '900', letterSpacing: .5, marginTop: 2 },
  error: { borderRadius: 17, backgroundColor: '#FFF1EF', padding: 12, flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  errorText: { flex: 1, color: '#A8473D', fontSize: 11.5, fontWeight: '800' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cardIcon: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  cardKicker: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: .8 },
  cardTitle: { color: colors.text, fontSize: 16.5, fontWeight: '900', marginTop: 3 },
  copy: { color: colors.mutedText, fontSize: 11.3, lineHeight: 17, fontWeight: '700', marginTop: 5 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  searchBox: { flex: 1, minHeight: 49, borderRadius: 16, backgroundColor: '#F5F7F9', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7 },
  searchInput: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '700' },
  searchButton: { width: 49, height: 49, borderRadius: 16, backgroundColor: '#6651C7', alignItems: 'center', justifyContent: 'center' },
  results: { marginTop: 10, gap: 6 },
  result: { minHeight: 66, borderRadius: 17, backgroundColor: '#F8F9FB', padding: 8, flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatar: { width: 43, height: 43, borderRadius: 15, backgroundColor: '#E9E6FF', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#6651C7', fontSize: 12, fontWeight: '900' },
  resultName: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  resultMeta: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', marginTop: 3 },
  emptyInline: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', paddingVertical: 10 },
  loading: { minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 8 },
  loadingText: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  profileBlock: { gap: 10, marginTop: 10, marginBottom: 18 },
  profileHero: { borderRadius: 24, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  profileAvatar: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  profileAvatarText: { color: '#6651C7', fontSize: 15, fontWeight: '900' },
  profileName: { color: colors.text, fontSize: 16, fontWeight: '900' },
  profileMeta: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 3 },
  completionRing: { width: 68, height: 68, borderRadius: 34, borderWidth: 6, borderColor: '#7AC0B1', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.7)' },
  completionValue: { color: '#326B60', fontSize: 15, fontWeight: '900' },
  completionLabel: { color: '#5D8078', fontSize: 9, fontWeight: '900', letterSpacing: .4 },
  profileMetrics: { flexDirection: 'row', gap: 8 },
  smallMetric: { flex: 1, minHeight: 66, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8EAED', alignItems: 'center', justifyContent: 'center' },
  smallValue: { color: colors.text, fontSize: 18, fontWeight: '900' },
  smallLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: .45, marginTop: 2 },
  trend: { height: 150, flexDirection: 'row', alignItems: 'flex-end', gap: 5, marginTop: 15 },
  trendCol: { flex: 1, minWidth: 18, alignItems: 'center' },
  trendTrack: { height: 95, width: '100%', maxWidth: 24, borderRadius: 8, backgroundColor: '#EEF0F4', justifyContent: 'flex-end', overflow: 'hidden' },
  trendFill: { width: '100%', borderRadius: 8, backgroundColor: '#6651C7' },
  trendValue: { color: colors.text, fontSize: 9, fontWeight: '900', marginTop: 4 },
  trendDate: { color: colors.mutedText, fontSize: 9, fontWeight: '700', marginTop: 2, transform: [{ rotate: '-35deg' }] },
  insightGrid: { flexDirection: 'row', gap: 9, alignItems: 'stretch' },
  insightGridCompact: { flexDirection: 'column' },
  insight: { flex: 1, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8EAED', padding: 12 },
  insightIcon: { width: 35, height: 35, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  insightTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900', marginTop: 8, marginBottom: 5 },
  insightItem: { minHeight: 35, borderTopWidth: 1, borderTopColor: '#F0F1F3', paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 5 },
  insightLabel: { flex: 1, color: colors.mutedText, fontSize: 10, lineHeight: 12, fontWeight: '700' },
  insightCount: { color: '#6651C7', fontSize: 10, fontWeight: '900' },
  insightEmpty: { color: colors.mutedText, fontSize: 9, lineHeight: 13, fontWeight: '700', marginTop: 4 },
  evidenceRow: { minHeight: 46, borderTopWidth: 1, borderTopColor: '#EEF0F3', paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
  evidenceLabel: { flex: 1, color: colors.text, fontSize: 10.5, lineHeight: 14, fontWeight: '700' },
  countPill: { minWidth: 38, height: 28, borderRadius: 999, backgroundColor: '#E9F5F5', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  countText: { color: '#17677A', fontSize: 10, fontWeight: '900' },
  historyRow: { minHeight: 60, borderTopWidth: 1, borderTopColor: '#EEF0F3', flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#E0B16B' },
  historyDotDone: { backgroundColor: '#6DB49D' },
  historyTitle: { color: colors.text, fontSize: 10.5, fontWeight: '900' },
  historyMeta: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', marginTop: 3 },
  historyScore: { color: '#6651C7', fontSize: 11, fontWeight: '900' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 7, marginBottom: 9 },
  sectionKicker: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: .7 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 2 },
  refresh: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#EEF2F5', alignItems: 'center', justifyContent: 'center' },
  queue: { gap: 8 },
  queueCard: { width: '100%', minWidth: 0, borderRadius: 21, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E7E8EC', padding: 12, flexDirection: 'column', alignItems: 'stretch', gap: 9, overflow: 'hidden' },
  queueIndex: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  queueIndexText: { color: '#6651C7', fontSize: 11, fontWeight: '900' },
  queueName: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  queueMeta: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', marginTop: 3 },
  reviewPill: { minHeight: 27, borderRadius: 999, backgroundColor: '#FFF0EA', paddingHorizontal: 8, justifyContent: 'center' },
  reviewText: { color: '#B65B47', fontSize: 9, fontWeight: '900', letterSpacing: .45 },
  optionalEvaluationCallout: { borderRadius: 18, backgroundColor: '#EFF8F7', borderWidth: 1, borderColor: '#D4ECE8', padding: 11, flexDirection: 'row', gap: 9, alignItems: 'flex-start', marginTop: 10, marginBottom: 4 },
  optionalEvaluationIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#DDF1EE', alignItems: 'center', justifyContent: 'center' },
  optionalEvaluationTitle: { color: '#17677A', fontSize: 11.5, fontWeight: '900' },
  optionalEvaluationText: { color: '#4F6970', fontSize: 9.8, lineHeight: 14.5, fontWeight: '700', marginTop: 2 },
  optionalRatingHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  naPill: { minWidth: 44, height: 27, borderRadius: 999, borderWidth: 1, borderColor: '#D9DEE5', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  naPillActive: { backgroundColor: '#E9F5F5', borderColor: '#BFDCD9' },
  naPillText: { color: '#7A8694', fontSize: 8.5, fontWeight: '900', letterSpacing: .45 },
  naPillTextActive: { color: '#17677A' },
  reviewHero: { borderRadius: 29, padding: 17, marginBottom: 11, overflow: 'hidden' },
  reviewHeroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  routePill: { minHeight: 31, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.11)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  routePillText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900', letterSpacing: .6 },
  snapshotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 13 },
  snapshot: { width: '48%', flexGrow: 0, flexShrink: 0, borderRadius: 15, backgroundColor: '#F7F9FA', borderWidth: 1, borderColor: '#E8EDF0', padding: 10, minHeight: 66, justifyContent: 'center' },
  snapshotLabel: { color: colors.mutedText, fontSize: 10, lineHeight: 11, fontWeight: '700' },
  snapshotValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  callout: { borderRadius: 16, backgroundColor: '#F7F8FA', padding: 11, marginTop: 9 },
  calloutLabel: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: .5 },
  calloutValue: { color: colors.text, fontSize: 10.8, lineHeight: 16, fontWeight: '700', marginTop: 4 },
  ratingBlock: { paddingVertical: 11, borderTopWidth: 1, borderTopColor: '#ECEEF1' },
  ratingTitleRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  numberLabel: { color: colors.text, fontSize: 11.5, fontWeight: '900' },
  sectionMeta: { color: colors.mutedText, fontSize: 9.2, lineHeight: 13, fontWeight: '700', marginTop: 2 },
  trainerRatingPill: { borderRadius: 999, backgroundColor: '#EEF7F1', paddingHorizontal: 8, paddingVertical: 6, maxWidth: 145 },
  trainerRatingText: { color: '#4E7562', fontSize: 9, lineHeight: 10, fontWeight: '900' },
  ratingChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 },
  ratingChoice: { borderRadius: 999, backgroundColor: '#F2F3F6', paddingVertical: 7, paddingHorizontal: 9 },
  ratingChoiceOn: { backgroundColor: '#6651C7' },
  ratingChoiceText: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900' },
  ratingChoiceTextOn: { color: '#FFFFFF' },
  qualityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 7 },
  qualityHeaderCopy: { flex: 1, minWidth: 0 },
  qualityHeaderMark: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  qualityCriterion: { borderTopWidth: 1, borderTopColor: '#ECEEF4', paddingVertical: 14, gap: 10 },
  qualityCriterionHeading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  qualityLabel: { color: colors.text, fontSize: 11.5, fontWeight: '900' },
  qualityOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  qualityStarButton: { flex: 1, flexBasis: '46%', minWidth: 114, borderRadius: 17, overflow: 'hidden', borderWidth: 1, borderColor: '#E2DDED' },
  qualityStarSelected: { borderColor: '#6651C7' },
  qualityStarSurface: { minHeight: 70, paddingVertical: 11, paddingHorizontal: 12, justifyContent: 'center', gap: 6 },
  qualityStarRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  qualityStarIcons: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  qualityStarText: { fontSize: 11.5, fontWeight: '900', color: '#75618C' },
  qualityStarTextSelected: { color: '#FFFFFF' },
  qualityVerdict: { fontSize: 10.5, fontWeight: '800', color: '#635A75' },
  qualityVerdictSelected: { color: '#FFFFFF' },
  qualityStatusPill: { minHeight: 24, borderRadius: 999, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 4 },
  qualityStatusWarning: { backgroundColor: '#FFF2E8' },
  qualityStatusSuccess: { backgroundColor: '#EDF8F4' },
  qualityStatusText: { fontSize: 9, fontWeight: '900' },
  qualityStatusWarningText: { color: '#9A633D' },
  qualityStatusSuccessText: { color: '#276D62' },
  qualityFeedback: { marginTop: 10 },
  qualityLateSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E7E3F3', gap: 10 },
  qualityLateHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qualityLateIcon: { width: 40, height: 40, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  qualityLateTitleBlock: { flex: 1, minWidth: 0 },
  qualityLateTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  qualityLateSubtitle: { color: colors.mutedText, fontSize: 10, lineHeight: 14, fontWeight: '700', marginTop: 3 },
  qualityLateChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  qualityLateChoice: { flex: 1, flexBasis: '46%', minWidth: 114, minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: '#E2DEEC', backgroundColor: '#F8F7FB', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10 },
  qualityLateChoiceSelected: { backgroundColor: '#F0EDFF', borderColor: '#6651C7' },
  qualityLateChoiceText: { color: '#6B627A', fontSize: 11, fontWeight: '800' },
  qualityLateChoiceTextSelected: { color: '#5546A4' },
  qualityLateInput: { marginTop: 0, borderWidth: 1, borderColor: '#E8E3F0', backgroundColor: '#FCFBFF' },
  textArea: { minHeight: 112, borderRadius: 16, backgroundColor: '#F7F8FA', padding: 12, color: colors.text, fontSize: 11.5, lineHeight: 17, textAlignVertical: 'top', marginTop: 8 },
  textAreaCompact: { minHeight: 88, backgroundColor: '#FFFFFF' },
  charCount: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'right', marginTop: 5 },
  charCountNeeded: { color: '#A8473D' },
  returnPanel: { borderRadius: 20, backgroundColor: '#FFF8F3', borderWidth: 1, borderColor: '#F1DACD', padding: 13, marginTop: 10 },
  decisionRow: { flexDirection: 'row', gap: 8, marginTop: 11 },
  decisionRowCompact: { flexDirection: 'column' },
  returnButton: { flex: 1, minHeight: 50, borderRadius: 16, backgroundColor: '#FFF0EA', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  returnButtonText: { color: '#B65B47', fontSize: 10.5, fontWeight: '900' },
  finalButton: { flex: 1.2, minHeight: 50, borderRadius: 16, backgroundColor: '#2F7659', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  finalButtonText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' },  queueTopRow:{width:'100%',minWidth:0,flexDirection:'row',alignItems:'center',gap:9}, queuePeople:{width:'100%',minWidth:0,flexDirection:'row',alignItems:'stretch',gap:8}, queuePerson:{flex:1,minWidth:0,minHeight:52,borderRadius:14,backgroundColor:'#F7F8FB',borderWidth:1,borderColor:'#ECEEF3',paddingHorizontal:10,paddingVertical:9,justifyContent:'center'}, queuePersonLabel:{color:'#818B97',fontSize:7.4,fontWeight:'900',letterSpacing:.52}, queuePersonValue:{color:colors.text,fontSize:9,lineHeight:12,fontWeight:'800',marginTop:3},
  profileEducator:{color:'#6651C7',fontSize:9.2,fontWeight:'900',marginTop:4}, historyEducator:{color:'#6C6684',fontSize:8.8,fontWeight:'700',marginTop:3},
  identityNote:{color:colors.mutedText,fontSize:9.5,lineHeight:14,fontWeight:'700',marginTop:10}, satisfactionReadOnly:{marginTop:12,borderRadius:15,backgroundColor:'#F4F1FF',padding:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}, satisfactionReadOnlyLabel:{color:'#6651C7',fontSize:8.8,fontWeight:'900',letterSpacing:.55}, satisfactionReadOnlyValue:{color:'#6651C7',fontSize:13,fontWeight:'900'}, readOnlyNote:{color:colors.text,fontSize:11.2,lineHeight:18,fontWeight:'600',marginTop:7}, directCallout:{borderRadius:16,backgroundColor:'#EDF7F8',padding:11,marginTop:10,flexDirection:'row',gap:8,alignItems:'flex-start'}, directCalloutText:{flex:1,color:'#3D6870',fontSize:10,lineHeight:15,fontWeight:'700'}, educatorReadRating:{borderTopWidth:1,borderTopColor:'#EDF0F2',paddingVertical:11,flexDirection:'row',alignItems:'flex-start',gap:9}, criterionReadComment:{borderRadius:12,backgroundColor:'#FFF5F0',padding:8,marginTop:7}, criterionReadLabel:{color:'#A85543',fontSize:7.8,fontWeight:'900',letterSpacing:.55}, criterionReadText:{color:'#765A54',fontSize:9.5,lineHeight:14,fontWeight:'700',marginTop:3},
  deleteCard:{borderWidth:1,borderColor:'#F0D4CE',backgroundColor:'#FFFDFC'}, deleteToggle:{flexDirection:'row',alignItems:'center',gap:10}, deleteIcon:{width:40,height:40,borderRadius:14,backgroundColor:'#FFF0ED',alignItems:'center',justifyContent:'center'}, deleteKicker:{color:'#A8473D',fontSize:8.5,fontWeight:'900',letterSpacing:.7}, deleteTitle:{color:colors.text,fontSize:13,fontWeight:'900',marginTop:2}, deleteCopy:{color:colors.mutedText,fontSize:9.3,lineHeight:13,fontWeight:'700',marginTop:2}, deleteBody:{borderTopWidth:1,borderTopColor:'#F2DFDA',marginTop:12,paddingTop:2}, deleteButton:{minHeight:48,borderRadius:16,backgroundColor:'#A8473D',marginTop:10,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7}, deleteButtonText:{color:'#FFFFFF',fontSize:10.3,fontWeight:'900'},
  metricActive:{backgroundColor:'rgba(255,255,255,.10)',borderRadius:14},
  preceptorPanel:{marginTop:-1,marginBottom:12,borderRadius:25,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E4E8EF',padding:14,shadowColor:'#101B3D',shadowOpacity:.08,shadowRadius:18,shadowOffset:{width:0,height:8},elevation:4},
  preceptorPanelHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10}, preceptorPanelKicker:{color:'#6651C7',fontSize:8.5,fontWeight:'900',letterSpacing:.85}, preceptorPanelTitle:{color:colors.text,fontSize:18,fontWeight:'900',marginTop:3}, livePill:{height:27,borderRadius:999,backgroundColor:'#EFF8F3',paddingHorizontal:9,flexDirection:'row',alignItems:'center',gap:5}, liveDot:{width:6,height:6,borderRadius:3,backgroundColor:'#4F9A72'}, liveText:{color:'#4F7E64',fontSize:8,fontWeight:'900',letterSpacing:.6},
  filterRow:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:12,marginBottom:5}, filterChip:{minHeight:30,borderRadius:999,backgroundColor:'#F4F5F8',paddingHorizontal:10,alignItems:'center',justifyContent:'center'}, filterChipOn:{backgroundColor:'#6651C7'}, filterChipText:{color:'#7C8592',fontSize:8,fontWeight:'900',letterSpacing:.45}, filterChipTextOn:{color:'#FFFFFF'}, preceptorList:{marginTop:4}, preceptorItem:{minHeight:94,borderTopWidth:1,borderTopColor:'#EEF0F4',paddingVertical:11,flexDirection:'row',alignItems:'center',gap:10}, preceptorIndex:{width:38,height:38,borderRadius:14,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'}, preceptorIndexText:{color:'#6651C7',fontSize:10,fontWeight:'900'}, preceptorNameRow:{flexDirection:'row',alignItems:'center',gap:6}, preceptorName:{flex:1,color:colors.text,fontSize:12.5,fontWeight:'900'}, preceptorMeta:{color:colors.mutedText,fontSize:9.5,fontWeight:'700',marginTop:3}, preceptorOwner:{color:'#5B6470',fontSize:9.5,fontWeight:'800',marginTop:4}, preceptorAge:{color:'#63758A',fontSize:9,fontWeight:'800',marginTop:4}, preceptorAgeOverdue:{color:'#B65B47'}, overduePill:{borderRadius:999,backgroundColor:'#FFF0EA',paddingHorizontal:7,paddingVertical:4}, overdueText:{color:'#B65B47',fontSize:7.5,fontWeight:'900',letterSpacing:.4},
  adjustmentsBox:{marginTop:12,borderRadius:17,backgroundColor:'#F4F1FF',borderWidth:1,borderColor:'#E4DFFD',padding:10}, adjustmentsHead:{flexDirection:'row',alignItems:'center',gap:6,marginBottom:4}, adjustmentsTitle:{color:'#6651C7',fontSize:8.5,fontWeight:'900',letterSpacing:.55}, adjustmentRow:{minHeight:38,borderTopWidth:1,borderTopColor:'#E5E0F7',flexDirection:'row',alignItems:'center',gap:8}, adjustmentLabel:{flex:1,color:colors.text,fontSize:9.5,fontWeight:'700'}, adjustmentValues:{color:'#6651C7',fontSize:10,fontWeight:'900'}, directVerifyCard:{width:'48%',flexGrow:0,flexShrink:0,borderRadius:16,backgroundColor:'#F7F9FA',borderWidth:1,borderColor:'#E8EDF0',padding:10,minHeight:112}, directVerifyRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:5,marginTop:8}, stepMini:{width:30,height:30,borderRadius:10,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'}, directVerifyInput:{flex:1,minWidth:36,height:34,borderRadius:10,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E2E6EC',color:colors.text,textAlign:'center',fontSize:13,fontWeight:'900',paddingHorizontal:4}, reportedHint:{color:'#818B97',fontSize:8,fontWeight:'700',marginTop:7},

});
