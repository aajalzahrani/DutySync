import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

import { useAppSession } from '../session/AppSessionContext';
import { PortalButton, PortalCard, PortalEmptyState, PortalField, PortalPage, PortalStatusBadge, PortalToolbar } from '../portal/ui/PortalPrimitives';
import { portalTheme, usePortalStyles, type PortalTheme } from '../portal/ui/portalTheme';
import { APP_CONTROL_POLICY_CONFIRMATION, emptyPolicyDraft, modeLabel } from './appControlPolicy';
import {
  cachedAppControlSnapshot,
  loadAppControl,
  previewAppControlImpact,
  publishAdvertisement,
  publishAppControlPolicy,
  registerKnownAppRelease,
  rollbackAdvertisement,
  rollbackAppControlPolicy,
  saveAdvertisementDraft,
  saveAppControlDraft,
  setAdvertisementStatus,
  validateAppControlDraft,
  updateAdsSettings,
} from './appControlService';
import type { AppControlAdvertisement, AppControlMode, AppControlPolicy, AppControlSnapshot } from './appControlTypes';

type Tab = 'overview' | 'release' | 'announcements' | 'mobile-ads' | 'known-releases' | 'history';
type Feedback = { tone: 'success' | 'error' | 'warning'; message: string } | null;

const tabs: Array<{ key: Tab; label: string; icon: string }> = [
  { key: 'overview', label: 'Overview', icon: 'grid-outline' },
  { key: 'release', label: 'Release Policy', icon: 'rocket-outline' },
  { key: 'announcements', label: 'Announcements', icon: 'megaphone-outline' },
  { key: 'mobile-ads', label: 'Mobile Ads', icon: 'phone-portrait-outline' },
  { key: 'known-releases', label: 'Known Releases', icon: 'layers-outline' },
  { key: 'history', label: 'History', icon: 'time-outline' },
];
const modes: AppControlMode[] = ['off', 'recommended', 'mandatory_store', 'mandatory_ota', 'maintenance'];

export default function AppControlScreen({ navigation }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const session = useAppSession();
  const accountKey = String(session.authUid || session.employeeId || 'owner');
  const cached = cachedAppControlSnapshot(accountKey);
  const [snapshot, setSnapshot] = useState<AppControlSnapshot | null>(cached);
  const [draft, setDraft] = useState<AppControlPolicy>(cached?.draft || emptyPolicyDraft());
  const [tab, setTab] = useState<Tab>('overview');
  const [initialLoading, setInitialLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loadError, setLoadError] = useState('');
  const [effectiveAt, setEffectiveAt] = useState(dateInput(draft.effectiveAt));
  const [expiresAt, setExpiresAt] = useState(dateInput(draft.expiresAt));
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishStep, setPublishStep] = useState(1);
  const [confirmation, setConfirmation] = useState('');
  const [releaseForm, setReleaseForm] = useState({ platform: 'android', applicationVersion: '', buildNumber: '', runtimeVersion: '', updateId: '' });
  const [adDraft, setAdDraft] = useState<Partial<AppControlAdvertisement>>(emptyAdvertisement());
  const [adsEnabled, setAdsEnabled] = useState(cached?.adsSettings?.enabled ?? true);
  const requestSequenceRef = useRef(0);

  const authorized = session.verificationStatus === 'verified' && session.effectiveAccess?.allowed && session.viewerCanonicalRole === 'owner' && !session.isDemo;

  const refresh = useCallback(async (force = false) => {
    if (!authorized) return;
    const requestSequence = ++requestSequenceRef.current;
    if (!snapshot) setInitialLoading(true); else setRefreshing(true);
    try {
      const next = await loadAppControl(accountKey, force);
      if (requestSequence !== requestSequenceRef.current) return;
      setSnapshot(next);
      const nextDraft = next.draft || emptyPolicyDraft();
      setDraft(nextDraft);
      setEffectiveAt(dateInput(nextDraft.effectiveAt));
      setExpiresAt(dateInput(nextDraft.expiresAt));
      setAdsEnabled(next.adsSettings?.enabled ?? true);
      setLoadError('');
      setFeedback(null);
    } catch (error) {
      if (requestSequence === requestSequenceRef.current) {
        const message = errorMessage(error);
        setLoadError(message);
        setFeedback({ tone: 'error', message });
      }
    } finally {
      if (requestSequence === requestSequenceRef.current) {
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [accountKey, authorized, snapshot]);

  useEffect(() => {
    requestSequenceRef.current += 1;
    if (authorized) void refresh(false);
    return () => { requestSequenceRef.current += 1; };
  }, [accountKey, authorized]);

  const updatePolicy = (patch: Partial<AppControlPolicy>) => setDraft((current) => ({ ...current, ...patch }));
  const updateNative = (platform: 'ios' | 'android', patch: Record<string, unknown>) => setDraft((current) => ({ ...current, [platform]: { ...current[platform], ...patch } }));

  async function runAction(key: string, action: () => Promise<unknown>, success: string) {
    if (busyAction) return;
    setBusyAction(key);
    setFeedback(null);
    try {
      await action();
      setFeedback({ tone: 'success', message: success });
      await refresh(true);
    } catch (error) {
      setFeedback({ tone: 'error', message: errorMessage(error) });
    } finally {
      setBusyAction('');
    }
  }

  function policyPayload() {
    return { ...draft, effectiveAt: millisOrNull(effectiveAt), expiresAt: millisOrNull(expiresAt) };
  }

  async function validateDraft() {
    if (busyAction) return;
    setBusyAction('validate-policy');
    try {
      const result = await validateAppControlDraft(policyPayload());
      setFeedback(result.valid ? (result.warnings.length ? { tone: 'warning', message: result.warnings.join(' ') } : { tone: 'success', message: 'Policy is valid.' }) : { tone: 'error', message: result.errors.join(' ') });
    } catch (error) { setFeedback({ tone: 'error', message: errorMessage(error) }); }
    finally { setBusyAction(''); }
  }

  async function previewDraft() {
    if (busyAction) return;
    setBusyAction('preview-policy');
    try {
      const result = await previewAppControlImpact(policyPayload());
      setFeedback(result.valid ? (result.warnings.length ? { tone: 'warning', message: result.warnings.join(' ') } : { tone: 'success', message: 'No release conflicts found.' }) : { tone: 'error', message: result.errors.join(' ') });
    } catch (error) { setFeedback({ tone: 'error', message: errorMessage(error) }); }
    finally { setBusyAction(''); }
  }

  if (!authorized) {
    return <PortalEmptyState title="Access restricted" message="App Control is available to the verified Owner." icon="lock-closed-outline" action={navigation?.canGoBack?.() ? <PortalButton label="Go Back" icon="arrow-back" onPress={() => navigation.goBack()} /> : undefined} />;
  }
  if (initialLoading && !snapshot) {
    return <View style={styles.loading}><ActivityIndicator color={portalTheme.colors.coral} /><Text style={styles.loadingText}>Loading App Control</Text></View>;
  }
  if (!snapshot && loadError) {
    return (
      <PortalEmptyState
        title="App Control could not load"
        message={loadError}
        icon="cloud-offline-outline"
        action={<PortalButton label="Retry" icon="refresh" onPress={() => void refresh(true)} />}
      />
    );
  }

  const runtimeRevision = Number(snapshot?.runtime?.revision || 0);
  const runtimeSource = snapshot?.runtimeSource || 'none';
  const runtimeSourceLabel = runtimeSource === 'appControlRuntime/current'
    ? 'App Control runtime'
    : runtimeSource === 'settings/appVersionControl'
      ? 'Legacy Firebase state'
      : 'No runtime configured';
  const runtimeSourceTone: 'success' | 'warning' = runtimeSource === 'appControlRuntime/current' ? 'success' : 'warning';
  const announcements = [...(snapshot?.advertisementDrafts || []), ...(snapshot?.advertisements || [])];

  return (
    <PortalPage>
      <PortalToolbar>
        <View><Text style={styles.kicker}>OWNER</Text><Text style={styles.pageTitle}>App Control</Text><Text style={styles.pageSubtitle}>Release policy, mobile ads, announcements, and publication history.</Text></View>
        <View style={styles.toolbarActions}>
          <PortalStatusBadge label={runtimeSourceLabel} tone={runtimeSourceTone} />
          <PortalButton label={refreshing ? 'Refreshing' : 'Refresh'} icon="refresh" busy={refreshing} disabled={!!busyAction} onPress={() => void refresh(true)} />
        </View>
      </PortalToolbar>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {tabs.map((item) => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: tab === item.key }} onPress={() => setTab(item.key)} style={[styles.tab, tab === item.key && styles.tabActive]}><Ionicons name={item.icon as any} size={16} color={tab === item.key ? '#FFFFFF' : portalTheme.colors.muted} /><Text style={[styles.tabText, tab === item.key && styles.tabTextActive]}>{item.label}</Text></Pressable>)}
      </ScrollView>

      {feedback ? <View accessibilityLiveRegion="polite" style={[styles.feedback, feedback.tone === 'error' && styles.feedbackError, feedback.tone === 'warning' && styles.feedbackWarning]}><Text style={styles.feedbackText}>{feedback.message}</Text></View> : null}

      {tab === 'overview' ? <Overview snapshot={snapshot} draft={draft} onOpen={setTab} /> : null}
      {tab === 'release' ? (
        <View style={styles.sectionGap}>
          <PortalCard>
            <Text style={styles.sectionTitle}>General Policy</Text>
            <View style={styles.segmented}>{modes.map((mode) => <Pressable key={mode} accessibilityRole="radio" accessibilityState={{ checked: draft.mode === mode }} onPress={() => updatePolicy({ mode })} style={[styles.segment, draft.mode === mode && styles.segmentActive]}><Text style={[styles.segmentText, draft.mode === mode && styles.segmentTextActive]}>{modeLabel(mode)}</Text></Pressable>)}</View>
          </PortalCard>

          <View style={styles.twoColumns}>
            {(['ios', 'android'] as const).map((platform) => {
              const value = draft[platform];
              const buildKey = platform === 'ios' ? 'minimumBuildNumber' : 'minimumVersionCode';
              const latestBuildKey = platform === 'ios' ? 'latestBuildNumber' : 'latestVersionCode';
              return (
                <PortalCard key={platform} style={styles.column}>
                  <Text style={styles.sectionTitle}>{platform === 'ios' ? 'iOS' : 'Android'}</Text>
                  <View style={styles.fieldGrid}>
                    <PortalField label="Minimum App Version" value={value.minimumApplicationVersion || ''} onChangeText={(next) => updateNative(platform, { minimumApplicationVersion: next || null })} />
                    <PortalField label={platform === 'ios' ? 'Minimum Build Number' : 'Minimum Version Code'} value={String((value as any)[buildKey] ?? '')} onChangeText={(next) => updateNative(platform, { [buildKey]: numberOrNull(next) })} inputMode="numeric" semanticType="number" minimum={0} step={1} />
                    <PortalField label="Latest App Version" value={value.latestApplicationVersion || ''} onChangeText={(next) => updateNative(platform, { latestApplicationVersion: next || null })} />
                    <PortalField label={platform === 'ios' ? 'Latest Build Number' : 'Latest Version Code'} value={String((value as any)[latestBuildKey] ?? '')} onChangeText={(next) => updateNative(platform, { [latestBuildKey]: numberOrNull(next) })} inputMode="numeric" semanticType="number" minimum={0} step={1} />
                    <PortalField label="Store URL" value={value.storeUrl || ''} onChangeText={(next) => updateNative(platform, { storeUrl: next || null })} inputMode="url" semanticType="url" />
                    <PortalField label="Required Runtime Version" value={value.requiredRuntimeVersion || ''} onChangeText={(next) => updateNative(platform, { requiredRuntimeVersion: next || null })} />
                    <PortalField label="Minimum OTA Created At" value={dateInput(value.minimumOtaCreatedAt)} onChangeText={(next) => updateNative(platform, { minimumOtaCreatedAt: millisOrNull(next) })} semanticType="datetime-local" />
                    <PortalField label="Blocked Update IDs" value={blockedIdsInput(value.blockedUpdateIds)} onChangeText={(next) => updateNative(platform, { blockedUpdateIds: parseBlockedIds(next) })} />
                    <Text style={styles.body}>Normal OTA publishes are never pinned by exact Update ID. Use the date floor or blocklist only when an OTA must be forced or blocked.</Text>
                  </View>
                </PortalCard>
              );
            })}
          </View>

          <View style={styles.twoColumns}>
            <PortalCard style={styles.column}><Text style={styles.sectionTitle}>Message and Dates</Text><View style={styles.fieldGrid}><PortalField label="English Message" value={draft.message.en} onChangeText={(en) => updatePolicy({ message: { ...draft.message, en } })} multiline /><PortalField label="Arabic Message" value={draft.message.ar} onChangeText={(ar) => updatePolicy({ message: { ...draft.message, ar } })} multiline /><PortalField label="Effective At" value={effectiveAt} onChangeText={setEffectiveAt} semanticType="datetime-local" /><PortalField label="Expires At" value={expiresAt} onChangeText={setExpiresAt} semanticType="datetime-local" /></View></PortalCard>
            <PortalCard style={styles.column}><Text style={styles.sectionTitle}>Web and Safety</Text><View style={styles.fieldGrid}><PortalField label="Minimum Portal Revision" value={String(draft.web.minimumPortalRevision ?? '')} onChangeText={(value) => updatePolicy({ web: { ...draft.web, minimumPortalRevision: numberOrNull(value) } })} inputMode="numeric" semanticType="number" minimum={0} step={1} /><PortalField label="Grace Period Minutes" value={String(draft.gracePeriodMinutes || '')} onChangeText={(value) => updatePolicy({ gracePeriodMinutes: numberOrNull(value) || 0 })} inputMode="numeric" semanticType="number" minimum={0} step={1} /><ToggleRow label="Allow Offline Grace" value={draft.allowOfflineGrace} onValueChange={(allowOfflineGrace) => updatePolicy({ allowOfflineGrace })} /><ToggleRow label="Web Maintenance" value={draft.web.maintenanceEnabled} onValueChange={(maintenanceEnabled) => updatePolicy({ web: { ...draft.web, maintenanceEnabled } })} /></View></PortalCard>
          </View>

          <View style={styles.stickyActions}>
            <PortalButton label="Save Draft" icon="save-outline" tone="primary" busy={busyAction === 'save-policy'} disabled={!!busyAction} onPress={() => void runAction('save-policy', () => saveAppControlDraft(policyPayload()), 'Draft saved.')} />
            <PortalButton label="Validate" icon="checkmark-circle-outline" busy={busyAction === 'validate-policy'} disabled={!!busyAction} onPress={() => void validateDraft()} />
            <PortalButton label="Preview Impact" icon="eye-outline" busy={busyAction === 'preview-policy'} disabled={!!busyAction} onPress={() => void previewDraft()} />
            <PortalButton label="Publish" icon="cloud-upload-outline" tone="danger" disabled={!!busyAction || !draft.revision} onPress={() => { setPublishStep(1); setConfirmation(''); setPublishOpen(true); }} />
          </View>
        </View>
      ) : null}

      {tab === 'announcements' ? <Announcements snapshot={snapshot} adDraft={adDraft} setAdDraft={setAdDraft} busyAction={busyAction} runAction={runAction} /> : null}
      {tab === 'mobile-ads' ? <MobileAdsPanel snapshot={snapshot} value={adsEnabled} onChange={setAdsEnabled} busyAction={busyAction} runAction={runAction} /> : null}
      {tab === 'known-releases' ? <KnownReleases snapshot={snapshot} form={releaseForm} setForm={setReleaseForm} busyAction={busyAction} runAction={runAction} /> : null}
      {tab === 'history' ? <History snapshot={snapshot} runtimeRevision={runtimeRevision} busyAction={busyAction} runAction={runAction} /> : null}

      <PublishDialog open={publishOpen} step={publishStep} setStep={setPublishStep} draft={draft} confirmation={confirmation} setConfirmation={setConfirmation} busy={busyAction === 'publish-policy'} onClose={() => setPublishOpen(false)} onPublish={() => void runAction('publish-policy', async () => { await publishAppControlPolicy(draft, confirmation); setPublishOpen(false); }, 'Policy published.')} />
    </PortalPage>
  );
}

function Overview({ snapshot, draft, onOpen }: { snapshot: AppControlSnapshot | null; draft: AppControlPolicy; onOpen: (tab: Tab) => void }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const runtime = snapshot?.runtime;
  const legacy = snapshot?.legacyVersionControl;
  const source = snapshot?.runtimeSource || 'none';
  const cards = [
    ['Effective Mode', runtime ? modeLabel(runtime.mode) : 'Off'],
    ['Published Revision', String(runtime?.revision || 0)],
    ['Draft Revision', String(draft.revision || 0)],
    ['Active Announcements', String(snapshot?.advertisements?.filter((item) => item.status === 'published').length || 0)],
    ['Mobile Ads', snapshot?.adsSettings?.enabled === false ? 'Disabled' : 'Enabled'],
  ];

  return (
    <View style={styles.sectionGap}>
      <View style={styles.metricGrid}>
        {cards.map(([label, value]) => (
          <PortalCard key={label} style={styles.metric}>
            <Text style={styles.metricLabel}>{label}</Text>
            <Text style={styles.metricValue}>{value}</Text>
          </PortalCard>
        ))}
      </View>

      <View style={styles.twoColumns}>
        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Current Policy</Text>
          <Text style={styles.body}>Source: {source}</Text>
          <Text style={styles.body}>iOS minimum: {runtime?.ios.minimumApplicationVersion || 'Not set'}</Text>
          <Text style={styles.body}>iOS build: {runtime?.ios.minimumBuildNumber ?? 'Not set'}</Text>
          <Text style={styles.body}>Android minimum: {runtime?.android.minimumApplicationVersion || 'Not set'}</Text>
          <Text style={styles.body}>Android version code: {runtime?.android.minimumVersionCode ?? 'Not set'}</Text>
          <Text style={styles.body}>Web revision: {runtime?.web.minimumPortalRevision ?? 'Not set'}</Text>
          <PortalButton label="Open Release Policy" icon="arrow-forward" onPress={() => onOpen('release')} />
        </PortalCard>

        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Legacy Native Control</Text>
          {legacy ? (
            <>
              <PortalStatusBadge
                label={legacy.forceUpdate ? 'Force update enabled' : 'Force update disabled'}
                tone={legacy.forceUpdate ? 'danger' : 'success'}
              />
              <Text style={styles.body}>Firebase document: settings/appVersionControl</Text>
              <Text style={styles.body}>iOS minimum build: {legacy.minimumIosBuildNumber || 'Not set'}</Text>
              <Text style={styles.body}>Android minimum code: {legacy.minimumAndroidVersionCode || 'Not set'}</Text>
              <Text style={styles.body}>Latest version: {legacy.latestVersionName || 'Not set'}</Text>
              <Text style={styles.body}>Sync revision: {legacy.appControlRevision || 'Legacy / not synced'}</Text>
              {source === 'settings/appVersionControl' ? (
                <Text style={styles.warningText}>The form is populated from the current legacy Firebase state. Save Draft and Publish to migrate it into App Control and keep both runtimes synchronized.</Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.body}>No legacy version-control document was found.</Text>
          )}
        </PortalCard>
      </View>

      <View style={styles.twoColumns}>
        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Announcements</Text>
          <Text style={styles.body}>{snapshot?.advertisements?.filter((item) => item.status === 'published').length || 0} published announcement(s).</Text>
          <PortalButton label="Manage Announcements" icon="arrow-forward" onPress={() => onOpen('announcements')} />
        </PortalCard>
        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Known Releases</Text>
          <Text style={styles.body}>{snapshot?.knownReleases?.length || 0} registered release(s).</Text>
          <PortalButton label="Open Known Releases" icon="arrow-forward" onPress={() => onOpen('known-releases')} />
        </PortalCard>
        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Mobile Ads</Text>
          <PortalStatusBadge label={snapshot?.adsSettings?.enabled === false ? 'Disabled' : 'Enabled'} tone={snapshot?.adsSettings?.enabled === false ? 'warning' : 'success'} />
          <Text style={styles.body}>Controls AdMob banner delivery on supported iOS and Android builds.</Text>
          <PortalButton label="Manage Mobile Ads" icon="arrow-forward" onPress={() => onOpen('mobile-ads')} />
        </PortalCard>
      </View>
    </View>
  );
}

function MobileAdsPanel({ snapshot, value, onChange, busyAction, runAction }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const current = snapshot?.adsSettings || { enabled: true, revision: 0, source: 'default' };
  const changed = value !== current.enabled;
  return (
    <View style={styles.sectionGap}>
      <View style={styles.twoColumns}>
        <PortalCard style={styles.column}>
          <View style={styles.adsHeader}>
            <View style={styles.adsIcon}><Ionicons name="phone-portrait-outline" size={22} color={portalTheme.colors.iconPrimary} /></View>
            <View style={styles.listText}>
              <Text style={styles.sectionTitle}>Mobile Advertising</Text>
              <Text style={styles.body}>Global AdMob banner switch for iOS and Android. Internal announcements are controlled separately.</Text>
            </View>
            <PortalStatusBadge label={current.enabled ? 'Currently enabled' : 'Currently disabled'} tone={current.enabled ? 'success' : 'warning'} />
          </View>
          <View style={styles.adsToggleCard}>
            <View style={styles.listText}>
              <Text style={styles.listTitle}>Show mobile ads</Text>
              <Text style={styles.listMeta}>The selected value is saved only after you press Apply.</Text>
            </View>
            <Switch accessibilityLabel="Show mobile ads" value={value} onValueChange={onChange} />
          </View>
          <View style={styles.actionRow}>
            <PortalButton
              label={value ? 'Apply: Enable Ads' : 'Apply: Disable Ads'}
              icon={value ? 'play-circle-outline' : 'pause-circle-outline'}
              tone={value ? 'primary' : 'danger'}
              busy={busyAction === 'update-mobile-ads'}
              disabled={!!busyAction || !changed}
              onPress={() => void runAction(
                'update-mobile-ads',
                () => updateAdsSettings(value, Number(current.revision || 0)),
                value ? 'Mobile ads enabled.' : 'Mobile ads disabled.',
              )}
            />
            {changed ? <PortalStatusBadge label="Unsaved change" tone="warning" /> : <PortalStatusBadge label="Saved" tone="success" />}
          </View>
        </PortalCard>

        <PortalCard style={styles.column}>
          <Text style={styles.sectionTitle}>Delivery Details</Text>
          <Text style={styles.body}>Firebase document: appSettings/ads</Text>
          <Text style={styles.body}>Revision: {current.revision || 0}</Text>
          <Text style={styles.body}>Source: {current.source === 'appSettings/ads' ? 'Firebase' : 'Default enabled state'}</Text>
          <View style={styles.adsNotice}>
            <Ionicons name="information-circle-outline" size={18} color={portalTheme.colors.warning} />
            <Text style={styles.adsNoticeText}>The setting is read by existing mobile banner components. Users see the new state when the banner next mounts or the screen is reopened.</Text>
          </View>
        </PortalCard>
      </View>
    </View>
  );
}

function Announcements({ snapshot, adDraft, setAdDraft, busyAction, runAction }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const rows = [...(snapshot?.advertisementDrafts || []), ...(snapshot?.advertisements || [])] as AppControlAdvertisement[];
  return <View style={styles.announcementLayout}><PortalCard style={styles.announcementList}><PortalToolbar><Text style={styles.sectionTitle}>Announcements</Text><PortalButton label="New" icon="add" onPress={() => setAdDraft(emptyAdvertisement())} /></PortalToolbar>{rows.length ? rows.map((item) => <Pressable key={`${item.status}:${item.id}`} onPress={() => setAdDraft(item)} style={styles.listRow}><View style={styles.listText}><Text style={styles.listTitle}>{item.titleEn || item.titleAr || 'Untitled'}</Text><Text style={styles.listMeta}>Revision {item.revision}</Text></View><PortalStatusBadge label={item.status} tone={item.status === 'published' ? 'success' : item.status === 'paused' ? 'warning' : 'neutral'} /></Pressable>) : <PortalEmptyState title="No announcements" message="Create an announcement draft." />}</PortalCard><PortalCard style={styles.announcementEditor}><Text style={styles.sectionTitle}>{adDraft.id ? 'Edit Announcement' : 'New Announcement'}</Text><View style={styles.fieldGrid}><PortalField label="English Title" value={adDraft.titleEn || ''} onChangeText={(titleEn) => setAdDraft((current: any) => ({ ...current, titleEn }))} /><PortalField label="Arabic Title" value={adDraft.titleAr || ''} onChangeText={(titleAr) => setAdDraft((current: any) => ({ ...current, titleAr }))} /><PortalField label="English Message" value={adDraft.bodyEn || ''} onChangeText={(bodyEn) => setAdDraft((current: any) => ({ ...current, bodyEn }))} multiline /><PortalField label="Arabic Message" value={adDraft.bodyAr || ''} onChangeText={(bodyAr) => setAdDraft((current: any) => ({ ...current, bodyAr }))} multiline /><PortalField label="Image URL" value={adDraft.imageUrl || ''} onChangeText={(imageUrl) => setAdDraft((current: any) => ({ ...current, imageUrl: imageUrl || null }))} inputMode="url" semanticType="url" /><PortalField label="Destination URL" value={adDraft.destinationUrl || ''} onChangeText={(destinationUrl) => setAdDraft((current: any) => ({ ...current, destinationUrl: destinationUrl || null }))} inputMode="url" semanticType="url" /><PortalField label="Platforms" value={(adDraft.platforms || []).join(', ')} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, platforms: list(value, true) }))} /><PortalField label="Placements" value={(adDraft.placements || []).join(', ')} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, placements: list(value) }))} /><PortalField label="Allowed Roles" value={(adDraft.allowedRoles || []).join(', ')} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, allowedRoles: list(value) }))} /><PortalField label="Priority" value={String(adDraft.priority ?? '')} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, priority: numberOrNull(value) || 0 }))} inputMode="numeric" semanticType="number" minimum={0} step={1} /><PortalField label="Starts At" value={dateInput(adDraft.startsAt)} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, startsAt: millisOrNull(value) }))} semanticType="datetime-local" /><PortalField label="Ends At" value={dateInput(adDraft.endsAt)} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, endsAt: millisOrNull(value) }))} semanticType="datetime-local" /><PortalField label="Maximum Impressions" value={String(adDraft.maximumImpressions ?? '')} onChangeText={(value) => setAdDraft((current: any) => ({ ...current, maximumImpressions: numberOrNull(value) }))} inputMode="numeric" semanticType="number" minimum={0} step={1} /><ToggleRow label="Dismissible" value={adDraft.dismissible !== false} onValueChange={(dismissible) => setAdDraft((current: any) => ({ ...current, dismissible }))} /></View><View style={styles.actionRow}><PortalButton label="Save Draft" icon="save-outline" tone="primary" disabled={!!busyAction} onPress={() => void runAction('save-ad', () => saveAdvertisementDraft(adDraft), 'Announcement draft saved.')} />{adDraft.status === 'draft' && adDraft.id ? <PortalButton label="Publish" icon="cloud-upload-outline" disabled={!!busyAction} onPress={() => void runAction('publish-ad', () => publishAdvertisement(adDraft), 'Announcement published.')} /> : null}{adDraft.status === 'published' ? <PortalButton label="Pause" icon="pause-outline" disabled={!!busyAction} onPress={() => void runAction('pause-ad', () => setAdvertisementStatus('pause', adDraft), 'Announcement paused.')} /> : null}{adDraft.status === 'paused' ? <PortalButton label="Resume" icon="play-outline" disabled={!!busyAction} onPress={() => void runAction('resume-ad', () => setAdvertisementStatus('resume', adDraft), 'Announcement resumed.')} /> : null}{adDraft.id && !['draft', 'archived'].includes(String(adDraft.status)) ? <PortalButton label="Archive" icon="archive-outline" tone="danger" disabled={!!busyAction} onPress={() => void runAction('archive-ad', () => setAdvertisementStatus('archive', adDraft), 'Announcement archived.')} /> : null}</View></PortalCard><PortalCard style={styles.announcementPreview}><Text style={styles.metricLabel}>LIVE PREVIEW</Text><Text style={styles.previewTitle}>{adDraft.titleEn || adDraft.titleAr || 'Announcement title'}</Text><Text style={styles.body}>{adDraft.bodyEn || adDraft.bodyAr || 'Announcement message'}</Text><PortalStatusBadge label={(adDraft.platforms || []).join(' · ') || 'No platform'} /></PortalCard></View>;
}

function KnownReleases({ snapshot, form, setForm, busyAction, runAction }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={styles.sectionGap}><PortalCard><Text style={styles.sectionTitle}>Register Known Release</Text><View style={styles.fieldGrid}><PortalField label="Platform" value={form.platform} onChangeText={(platform) => setForm((current: any) => ({ ...current, platform }))} options={[{ label: 'Android', value: 'android' }, { label: 'iOS', value: 'ios' }, { label: 'Web', value: 'web' }]} /><PortalField label="App Version" value={form.applicationVersion} onChangeText={(applicationVersion) => setForm((current: any) => ({ ...current, applicationVersion }))} /><PortalField label="Build" value={form.buildNumber} onChangeText={(buildNumber) => setForm((current: any) => ({ ...current, buildNumber }))} inputMode="numeric" semanticType="number" minimum={0} step={1} /><PortalField label="Runtime Version" value={form.runtimeVersion} onChangeText={(runtimeVersion) => setForm((current: any) => ({ ...current, runtimeVersion }))} /><PortalField label="Update ID" value={form.updateId} onChangeText={(updateId) => setForm((current: any) => ({ ...current, updateId }))} /></View><PortalButton label="Register Release" icon="add-circle-outline" tone="primary" disabled={!!busyAction} onPress={() => void runAction('register-release', () => registerKnownAppRelease({ ...form, buildNumber: numberOrNull(form.buildNumber) }), 'Release registered.')} /></PortalCard><PortalCard><Text style={styles.sectionTitle}>Known Releases</Text>{snapshot?.knownReleases?.length ? snapshot.knownReleases.map((item: any, index: number) => <View key={item.id || index} style={styles.listRow}><View style={styles.listText}><Text style={styles.listTitle}>{item.platform || 'Platform'} · {item.applicationVersion || 'Version'}</Text><Text style={styles.listMeta}>Build {item.buildNumber ?? 'Not set'} · Runtime {item.runtimeVersion || 'Not set'}</Text></View></View>) : <PortalEmptyState title="No known releases" message="Registered releases will appear here." />}</PortalCard></View>;
}

function History({ snapshot, runtimeRevision, busyAction, runAction }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={styles.sectionGap}><PortalCard><Text style={styles.sectionTitle}>Policy History</Text>{snapshot?.history?.length ? snapshot.history.map((item: AppControlPolicy) => <View key={item.revision} style={styles.listRow}><View style={styles.listText}><Text style={styles.listTitle}>Revision {item.revision}</Text><Text style={styles.listMeta}>{modeLabel(item.mode)} · {item.status}</Text></View><PortalButton label="Rollback" icon="return-up-back-outline" tone="danger" disabled={!!busyAction || item.revision === runtimeRevision} onPress={() => void runAction('rollback', () => rollbackAppControlPolicy(runtimeRevision, item.revision), `Restored revision ${item.revision}.`)} /></View>) : <PortalEmptyState title="No published history" message="Published policy revisions will appear here." />}</PortalCard><PortalCard><Text style={styles.sectionTitle}>Announcement History</Text>{snapshot?.advertisementHistory?.length ? snapshot.advertisementHistory.map((historical: AppControlAdvertisement) => { const current = snapshot.advertisements.find((item: AppControlAdvertisement) => item.id === historical.id); return <View key={`${historical.id}:${historical.revision}`} style={styles.listRow}><View style={styles.listText}><Text style={styles.listTitle}>{historical.titleEn || historical.titleAr}</Text><Text style={styles.listMeta}>Revision {historical.revision}</Text></View>{current && current.revision !== historical.revision ? <PortalButton label="Rollback" icon="return-up-back-outline" tone="danger" disabled={!!busyAction} onPress={() => void runAction('rollback-ad', () => rollbackAdvertisement(current, historical.revision), `Restored announcement revision ${historical.revision}.`)} /> : null}</View>; }) : <PortalEmptyState title="No announcement history" message="Published announcement revisions will appear here." />}</PortalCard></View>;
}

function PublishDialog({ open, step, setStep, draft, confirmation, setConfirmation, busy, onClose, onPublish }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <Modal transparent visible={open} animationType="fade" onRequestClose={onClose}><View style={styles.dialogOverlay}><View style={styles.dialog}><Text style={styles.metricLabel}>PUBLISH POLICY · STEP {step} OF 3</Text><Text style={styles.dialogTitle}>{step === 1 ? 'Review policy' : step === 2 ? 'Review impact' : 'Confirm publication'}</Text>{step === 1 ? <View style={styles.reviewList}><Text style={styles.body}>Mode: {modeLabel(draft.mode)}</Text><Text style={styles.body}>iOS minimum: {draft.ios.minimumApplicationVersion || 'Not set'}</Text><Text style={styles.body}>Android minimum: {draft.android.minimumApplicationVersion || 'Not set'}</Text></View> : null}{step === 2 ? <View style={styles.reviewList}><PortalStatusBadge label={draft.mode.startsWith('mandatory') ? 'Critical policy' : 'Standard policy'} tone={draft.mode.startsWith('mandatory') ? 'danger' : 'warning'} /><Text style={styles.body}>Validate and Preview Impact before publishing. Server validation remains authoritative.</Text></View> : null}{step === 3 ? <PortalField label="Type confirmation" value={confirmation} onChangeText={setConfirmation} placeholder={APP_CONTROL_POLICY_CONFIRMATION} /> : null}<View style={styles.dialogActions}><PortalButton label="Cancel" onPress={onClose} /><PortalButton label={step < 3 ? 'Continue' : 'Publish'} icon={step < 3 ? 'arrow-forward' : 'cloud-upload-outline'} tone={step < 3 ? 'primary' : 'danger'} busy={busy} disabled={step === 3 && confirmation !== APP_CONTROL_POLICY_CONFIRMATION} onPress={step < 3 ? () => setStep(step + 1) : onPublish} /></View></View></View></Modal>;
}

function ToggleRow({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (value: boolean) => void }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles); return <View style={styles.toggleRow}><Text style={styles.toggleLabel}>{label}</Text><Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} /></View>; }
function emptyAdvertisement(): Partial<AppControlAdvertisement> { return { type: 'announcement', titleEn: '', titleAr: '', bodyEn: '', bodyAr: '', platforms: ['ios', 'android', 'web'], placements: ['dashboard'], allowedRoles: [], priority: 0, startsAt: null, endsAt: null, dismissible: true, maximumImpressions: null, destinationUrl: null, imageUrl: null, revision: 0 }; }
function numberOrNull(value: string) { const clean = value.trim(); if (!clean) return null; const parsed = Number(clean); return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null; }
function millisOrNull(value: string) { const clean = value.trim(); if (!clean) return null; const parsed = Date.parse(clean); return Number.isFinite(parsed) ? parsed : null; }
function blockedIdsInput(value: unknown) { return Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean).join(', ') : ''; }
function parseBlockedIds(value: string) { return Array.from(new Set(value.split(/[\s,]+/g).map((item) => item.trim().toLowerCase()).filter(Boolean))).slice(0, 50); }
function dateInput(value: unknown) { if (!value) return ''; const millis = typeof (value as any)?.toMillis === 'function' ? (value as any).toMillis() : Number(value); if (!Number.isFinite(millis)) return ''; const date = new Date(millis); const pad = (part: number) => String(part).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
function list(value: string, lower = false) { return value.split(',').map((item) => lower ? item.trim().toLowerCase() : item.trim()).filter(Boolean); }
function errorMessage(error: any) {
  const code = String(error?.code || '').toLowerCase();
  if (code.includes('permission-denied')) return 'Your Firebase session is valid, but the Owner employee record could not be verified. Refresh after the App Control backend update is deployed.';
  if (code.includes('not-found') || code.includes('unimplemented')) return 'The App Control backend is not deployed for this Firebase project.';
  if (code.includes('unauthenticated')) return 'Your session expired. Sign out, sign in again, and retry.';
  return String(error?.message || error || 'Request failed.').replace(/^Firebase:\s*/i, '').replace(/\(functions\/[a-z-]+\)\.?/i, '').trim();
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  loading: { minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: portalTheme.colors.muted, fontSize: 13, fontWeight: '700' },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  kicker: { color: portalTheme.colors.coral, fontSize: 10, fontWeight: '900' },
  pageTitle: { ...portalTheme.typography.pageTitle, color: portalTheme.colors.textStrong, marginTop: 2 },
  pageSubtitle: { ...portalTheme.typography.body, color: portalTheme.colors.muted, marginTop: 3 },
  tabs: {
    minHeight: 42,
    alignItems: 'center',
    gap: 4,
    backgroundColor: portalTheme.colors.surface,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    borderRadius: portalTheme.radius.lg,
    padding: 4,
    ...portalTheme.shadows.soft,
  },
  tab: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: portalTheme.radius.md, paddingHorizontal: 12 },
  tabActive: { backgroundColor: portalTheme.colors.navy },
  tabText: { color: portalTheme.colors.muted, fontSize: 12, fontWeight: '800' },
  tabTextActive: { color: '#FFFFFF' },
  sectionGap: { gap: 12 },
  sectionTitle: { ...portalTheme.typography.sectionTitle, color: portalTheme.colors.text, marginBottom: 10 },
  body: { ...portalTheme.typography.body, color: portalTheme.colors.muted, marginBottom: 6 },
  warningText: { ...portalTheme.typography.body, color: portalTheme.colors.warning, fontWeight: '800', marginTop: 8 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { minWidth: 166, flexGrow: 1, padding: 14 },
  metricLabel: { color: portalTheme.colors.muted, fontSize: 10, fontWeight: '900' },
  metricValue: { color: portalTheme.colors.textStrong, fontSize: 22, lineHeight: 27, fontWeight: '900', marginTop: 6 },
  twoColumns: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  column: { minWidth: 300, flex: 1 },
  fieldGrid: { gap: 10 },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segment: { minHeight: 36, justifyContent: 'center', backgroundColor: portalTheme.colors.surfaceMuted, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.md, paddingHorizontal: 11 },
  segmentActive: { backgroundColor: portalTheme.colors.coralSoft, borderColor: portalTheme.colors.coral },
  segmentText: { color: portalTheme.colors.muted, fontSize: 11, fontWeight: '800' },
  segmentTextActive: { color: portalTheme.colors.text },
  toggleRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: 1, borderBottomColor: portalTheme.colors.border },
  toggleLabel: { color: portalTheme.colors.text, fontSize: 12, fontWeight: '800' },
  stickyActions: {
    position: 'sticky' as any,
    bottom: 10,
    zIndex: 4,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    backgroundColor: portalTheme.colors.headerSurface,
    borderWidth: 1,
    borderColor: portalTheme.colors.borderStrong,
    borderRadius: portalTheme.radius.lg,
    padding: 10,
    ...portalTheme.shadows.elevated,
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  adsHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  adsIcon: { width: 44, height: 44, borderRadius: portalTheme.radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft, borderWidth: 1, borderColor: '#F4CEC7' },
  adsToggleCard: { minHeight: 68, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.lg, backgroundColor: portalTheme.colors.surfaceMuted, paddingHorizontal: 14, paddingVertical: 11 },
  adsNotice: { marginTop: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1, borderColor: '#E3C58F', borderRadius: portalTheme.radius.md, backgroundColor: portalTheme.colors.warningSoft, padding: 11 },
  adsNoticeText: { flex: 1, color: portalTheme.colors.text, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  feedback: { backgroundColor: portalTheme.colors.successSoft, borderWidth: 1, borderColor: '#A8D4BF', borderRadius: portalTheme.radius.md, padding: 11 },
  feedbackError: { backgroundColor: portalTheme.colors.dangerSoft, borderColor: '#E4B0AD' },
  feedbackWarning: { backgroundColor: portalTheme.colors.warningSoft, borderColor: '#E3C58F' },
  feedbackText: { color: portalTheme.colors.text, fontSize: 12, fontWeight: '800' },
  announcementLayout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 },
  announcementList: { width: 264, maxWidth: '100%' },
  announcementEditor: { minWidth: 360, flex: 1 },
  announcementPreview: { width: 282, maxWidth: '100%', backgroundColor: portalTheme.colors.cream, borderColor: '#F2DCCB' },
  previewTitle: { color: portalTheme.colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900', marginVertical: 9 },
  listRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: portalTheme.colors.border, paddingVertical: 9 },
  listText: { minWidth: 160, flex: 1 },
  listTitle: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '900' },
  listMeta: { color: portalTheme.colors.muted, fontSize: 10, fontWeight: '700', marginTop: 3, textTransform: 'capitalize' },
  dialogOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(3,19,38,0.54)', padding: 20 },
  dialog: { width: '100%', maxWidth: 540, backgroundColor: portalTheme.colors.surface, borderRadius: portalTheme.radius.xl, borderWidth: 1, borderColor: portalTheme.colors.border, padding: 22, ...portalTheme.shadows.elevated },
  dialogTitle: { color: portalTheme.colors.textStrong, fontSize: 20, fontWeight: '900', marginTop: 7 },
  reviewList: { gap: 7, marginTop: 18 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 22 },
});
const styles = createPortalStyles(portalTheme);
