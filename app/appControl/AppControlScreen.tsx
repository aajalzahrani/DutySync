import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '../theme';
import { useAppSession } from '../session/AppSessionContext';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import ProfileJourneyHero from '../profile/ProfileJourneyChrome';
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
} from './appControlService';
import type { AppControlAdvertisement, AppControlMode, AppControlPolicy, AppControlSnapshot } from './appControlTypes';

type Tab = 'release' | 'advertisements' | 'history';
type Feedback = { tone: 'success' | 'error' | 'warning'; message: string } | null;

const modes: AppControlMode[] = ['off', 'recommended', 'mandatory_store', 'mandatory_ota', 'maintenance'];

function numberOrNull(value: string) {
  const clean = value.trim();
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function millisOrNull(value: string) {
  const clean = value.trim();
  if (!clean) return null;
  const parsed = Date.parse(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

function blockedIdsInput(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean).join(', ') : '';
}

function parseBlockedIds(value: string) {
  return Array.from(new Set(value.split(/[\s,]+/g).map((item) => item.trim().toLowerCase()).filter(Boolean))).slice(0, 50);
}

function dateInput(value: unknown) {
  if (!value) return '';
  const millis = typeof (value as any)?.toMillis === 'function' ? (value as any).toMillis() : Number(value);
  if (!Number.isFinite(millis)) return '';
  return new Date(millis).toISOString().slice(0, 16);
}

function errorMessage(error: any) {
  return String(error?.message || error || 'Request failed.').replace(/^Firebase:\s*/i, '').replace(/\(functions\/[a-z-]+\)\.?/i, '').trim();
}

function Field({ label, value, onChangeText, placeholder, keyboardType }: { label: string; value: string; onChangeText: (value: string) => void; placeholder?: string; keyboardType?: 'default' | 'numeric' | 'url' }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControl);
  const styles = appearance.styles;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} keyboardType={keyboardType} autoCapitalize="none" style={styles.input} />
    </View>
  );
}

function Button({ title, icon, tone = 'primary', disabled, onPress }: { title: string; icon: any; tone?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControl);
  const styles = appearance.styles;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[styles.button, tone === 'secondary' && styles.buttonSecondary, tone === 'danger' && styles.buttonDanger, disabled && styles.buttonDisabled]}>
      <Ionicons name={icon} size={17} color={tone === 'secondary' ? appearanceColor(colors.text, 'text') : '#FFFFFF'} />
      <Text style={[styles.buttonText, tone === 'secondary' && styles.buttonTextSecondary]}>{title}</Text>
    </Pressable>
  );
}

export default function AppControlScreen({ navigation }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControl);
  const styles = appearance.styles;
  const session = useAppSession();
  const { width } = useWindowDimensions();
  const accountKey = String(session.authUid || session.employeeId || 'owner');
  const cached = cachedAppControlSnapshot(accountKey);
  const [snapshot, setSnapshot] = useState<AppControlSnapshot | null>(cached);
  const [draft, setDraft] = useState<AppControlPolicy>(cached?.draft || emptyPolicyDraft());
  const [tab, setTab] = useState<Tab>('release');
  const [initialLoading, setInitialLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [confirmation, setConfirmation] = useState('');
  const [effectiveAt, setEffectiveAt] = useState(dateInput(draft.effectiveAt));
  const [expiresAt, setExpiresAt] = useState(dateInput(draft.expiresAt));
  const [releaseForm, setReleaseForm] = useState({ platform: 'android', applicationVersion: '', buildNumber: '', runtimeVersion: '', updateId: '' });
  const [adDraft, setAdDraft] = useState<Partial<AppControlAdvertisement>>({
    type: 'announcement', titleEn: '', titleAr: '', bodyEn: '', bodyAr: '', platforms: ['ios', 'android', 'web'], placements: ['dashboard'], allowedRoles: [], priority: 0, startsAt: null, endsAt: null, dismissible: true, maximumImpressions: null, destinationUrl: null, imageUrl: null, revision: 0,
  });
  const requestSequenceRef = useRef(0);

  const authorized = session.verificationStatus === 'verified' && session.effectiveAccess?.allowed && session.viewerCanonicalRole === 'owner' && !session.isDemo;

  const refresh = useCallback(async (force = false) => {
    if (!authorized) return;
    const requestSequence = ++requestSequenceRef.current;
    if (!snapshot) setInitialLoading(true);
    else setRefreshing(true);
    try {
      const next = await loadAppControl(accountKey, force);
      if (requestSequence !== requestSequenceRef.current) return;
      setSnapshot(next);
      const nextDraft = next.draft || emptyPolicyDraft();
      setDraft(nextDraft);
      setEffectiveAt(dateInput(nextDraft.effectiveAt));
      setExpiresAt(dateInput(nextDraft.expiresAt));
      setFeedback(null);
    } catch (error) {
      if (requestSequence !== requestSequenceRef.current) return;
      setFeedback({ tone: 'error', message: errorMessage(error) });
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

  async function saveDraft() {
    const payload = { ...draft, effectiveAt: millisOrNull(effectiveAt), expiresAt: millisOrNull(expiresAt) };
    await runAction('save-policy', () => saveAppControlDraft(payload), 'Draft saved.');
  }

  async function validateDraft() {
    if (busyAction) return;
    setBusyAction('validate-policy');
    try {
      const payload = { ...draft, effectiveAt: millisOrNull(effectiveAt), expiresAt: millisOrNull(expiresAt) };
      const result = await validateAppControlDraft(payload);
      if (!result.valid) setFeedback({ tone: 'error', message: result.errors.join(' ') });
      else if (result.warnings.length) setFeedback({ tone: 'warning', message: result.warnings.join(' ') });
      else setFeedback({ tone: 'success', message: 'Policy is valid.' });
    } catch (error) {
      setFeedback({ tone: 'error', message: errorMessage(error) });
    } finally {
      setBusyAction('');
    }
  }

  async function previewDraft() {
    if (busyAction) return;
    setBusyAction('preview-policy');
    try {
      const payload = { ...draft, effectiveAt: millisOrNull(effectiveAt), expiresAt: millisOrNull(expiresAt) };
      const result = await previewAppControlImpact(payload);
      if (!result.valid) setFeedback({ tone: 'error', message: result.errors.join(' ') });
      else if (result.warnings.length) setFeedback({ tone: 'warning', message: result.warnings.join(' ') });
      else setFeedback({ tone: 'success', message: 'No release conflicts found.' });
    } catch (error) {
      setFeedback({ tone: 'error', message: errorMessage(error) });
    } finally {
      setBusyAction('');
    }
  }

  if (!authorized) {
    return (
      <SafeAreaView style={styles.stateScreen}>
        <Ionicons name="lock-closed-outline" size={30} color={appearanceColor(colors.navy, 'text')} />
        <Text style={styles.stateTitle}>Access restricted</Text>
        <Text style={styles.stateText}>App Control is available to the verified Owner.</Text>
        {navigation?.canGoBack?.() ? <Button title="Go Back" icon="arrow-back" tone="secondary" onPress={() => navigation.goBack()} /> : null}
      </SafeAreaView>
    );
  }

  if (initialLoading && !snapshot) {
    return <SafeAreaView style={styles.stateScreen}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={styles.stateText}>Loading App Control</Text></SafeAreaView>;
  }

  const columns = width >= 980;
  const runtimeRevision = Number(snapshot?.runtime?.revision || 0);

  return (
    <SafeAreaView style={styles.screen}>
    <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={styles.content}>
      <ProfileJourneyHero
        title="App Control"
        subtitle="Release policy, maintenance, announcements, and protected release history."
        eyebrow="OWNER RELEASE CONTROL"
        kind="owner"
        tone="amber"
        onBack={navigation?.canGoBack?.() ? () => navigation.goBack() : undefined}
        rightAccessory={(
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={refreshing ? 'Refreshing App Control' : 'Refresh App Control'}
            accessibilityState={{ disabled: refreshing || !!busyAction }}
            disabled={refreshing || !!busyAction}
            onPress={() => void refresh(true)}
            style={[styles.heroRefresh, (refreshing || !!busyAction) && styles.buttonDisabled]}
          >
            {refreshing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="refresh" size={19} color="#FFFFFF" />}
          </Pressable>
        )}
      />

      <View style={styles.tabs}>
        {(['release', 'advertisements', 'history'] as Tab[]).map((item) => (
          <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => setTab(item)} style={[styles.tab, tab === item && styles.tabActive]}>
            <Text style={[styles.tabText, tab === item && styles.tabTextActive]}>{item === 'advertisements' ? 'Announcements' : item[0].toUpperCase() + item.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      {feedback ? <View style={[styles.feedback, feedback.tone === 'error' && styles.feedbackError, feedback.tone === 'warning' && styles.feedbackWarning]}><Text style={styles.feedbackText}>{feedback.message}</Text></View> : null}

      {tab === 'release' ? (
        <View style={styles.sectionGap}>
          <View style={styles.statusGrid}>
            <View style={styles.statusCard}><Text style={styles.statusLabel}>PUBLISHED MODE</Text><Text style={styles.statusValue}>{snapshot?.runtime ? modeLabel(snapshot.runtime.mode) : 'Not configured'}</Text></View>
            <View style={styles.statusCard}><Text style={styles.statusLabel}>PUBLISHED REVISION</Text><Text style={styles.statusValue}>{runtimeRevision || '-'}</Text></View>
            <View style={styles.statusCard}><Text style={styles.statusLabel}>DRAFT REVISION</Text><Text style={styles.statusValue}>{draft.revision || 'New'}</Text></View>
          </View>

          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Policy Mode</Text>
            <View style={styles.segmented}>
              {modes.map((mode) => <Pressable key={mode} onPress={() => updatePolicy({ mode })} style={[styles.segment, draft.mode === mode && styles.segmentActive]}><Text style={[styles.segmentText, draft.mode === mode && styles.segmentTextActive]}>{modeLabel(mode)}</Text></Pressable>)}
            </View>
          </View>

          <View style={[styles.columnRow, columns && styles.columnRowWide]}>
            {(['ios', 'android'] as const).map((platform) => {
              const value = draft[platform];
              const buildKey = platform === 'ios' ? 'minimumBuildNumber' : 'minimumVersionCode';
              return (
                <View key={platform} style={[styles.panel, styles.column]}>
                  <Text style={styles.panelTitle}>{platform === 'ios' ? 'iOS' : 'Android'}</Text>
                  <Field label="Minimum App Version" value={value.minimumApplicationVersion || ''} onChangeText={(next) => updateNative(platform, { minimumApplicationVersion: next || null })} placeholder="1.28.84" />
                  <Field label={platform === 'ios' ? 'Minimum Build Number' : 'Minimum Version Code'} value={String((value as any)[buildKey] ?? '')} onChangeText={(next) => updateNative(platform, { [buildKey]: numberOrNull(next) })} keyboardType="numeric" />
                  <Field label="Store URL" value={value.storeUrl || ''} onChangeText={(next) => updateNative(platform, { storeUrl: next || null })} keyboardType="url" />
                  <Field label="Required Runtime Version" value={value.requiredRuntimeVersion || ''} onChangeText={(next) => updateNative(platform, { requiredRuntimeVersion: next || null })} />
                  <Field label="Minimum OTA Created At" value={dateInput(value.minimumOtaCreatedAt)} onChangeText={(next) => updateNative(platform, { minimumOtaCreatedAt: millisOrNull(next) })} placeholder="2026-09-09T09:00" />
                  <Field label="Blocked Update IDs" value={blockedIdsInput(value.blockedUpdateIds)} onChangeText={(next) => updateNative(platform, { blockedUpdateIds: parseBlockedIds(next) })} placeholder="Comma-separated known-bad EAS Update IDs" />
                  <Text style={styles.policyHint}>Normal OTA publishes are never pinned by exact Update ID. Use the date floor or blocklist only when an OTA must be forced or blocked.</Text>
                </View>
              );
            })}
          </View>

          <View style={[styles.columnRow, columns && styles.columnRowWide]}>
            <View style={[styles.panel, styles.column]}>
              <Text style={styles.panelTitle}>Message</Text>
              <Field label="English" value={draft.message.en} onChangeText={(en) => updatePolicy({ message: { ...draft.message, en } })} />
              <Field label="Arabic" value={draft.message.ar} onChangeText={(ar) => updatePolicy({ message: { ...draft.message, ar } })} />
              <Field label="Effective At" value={effectiveAt} onChangeText={setEffectiveAt} placeholder="2026-08-03T14:00" />
              <Field label="Expires At" value={expiresAt} onChangeText={setExpiresAt} placeholder="2026-08-04T14:00" />
            </View>
            <View style={[styles.panel, styles.column]}>
              <Text style={styles.panelTitle}>Safety</Text>
              <Field label="Grace Period Minutes" value={String(draft.gracePeriodMinutes || '')} onChangeText={(value) => updatePolicy({ gracePeriodMinutes: numberOrNull(value) || 0 })} keyboardType="numeric" />
              <View style={styles.switchRow}><View><Text style={styles.switchTitle}>Allow Offline Grace</Text><Text style={styles.switchSub}>Use the configured grace period while offline.</Text></View><Switch value={draft.allowOfflineGrace} onValueChange={(allowOfflineGrace) => updatePolicy({ allowOfflineGrace })} /></View>
              <View style={styles.switchRow}><View><Text style={styles.switchTitle}>Web Maintenance</Text><Text style={styles.switchSub}>Keep Owner recovery available.</Text></View><Switch value={draft.web.maintenanceEnabled} onValueChange={(maintenanceEnabled) => updatePolicy({ web: { ...draft.web, maintenanceEnabled } })} /></View>
              <Field label="Publish Confirmation" value={confirmation} onChangeText={setConfirmation} placeholder={APP_CONTROL_POLICY_CONFIRMATION} />
            </View>
          </View>

          <View style={styles.actionRow}>
            <Button title="Save Draft" icon="save-outline" disabled={!!busyAction} onPress={() => void saveDraft()} />
            <Button title="Validate" icon="checkmark-circle-outline" tone="secondary" disabled={!!busyAction} onPress={() => void validateDraft()} />
            <Button title="Preview Impact" icon="eye-outline" tone="secondary" disabled={!!busyAction} onPress={() => void previewDraft()} />
            <Button title="Publish" icon="cloud-upload-outline" tone="danger" disabled={!!busyAction || !draft.revision} onPress={() => void runAction('publish-policy', () => publishAppControlPolicy(draft, confirmation), 'Policy published.')} />
          </View>

          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Known Release</Text>
            <View style={styles.inlineFields}>
              <Field label="Platform" value={releaseForm.platform} onChangeText={(platform) => setReleaseForm((current) => ({ ...current, platform }))} />
              <Field label="App Version" value={releaseForm.applicationVersion} onChangeText={(applicationVersion) => setReleaseForm((current) => ({ ...current, applicationVersion }))} />
              <Field label="Build" value={releaseForm.buildNumber} onChangeText={(buildNumber) => setReleaseForm((current) => ({ ...current, buildNumber }))} keyboardType="numeric" />
              <Field label="Runtime Version" value={releaseForm.runtimeVersion} onChangeText={(runtimeVersion) => setReleaseForm((current) => ({ ...current, runtimeVersion }))} />
              <Field label="Update ID" value={releaseForm.updateId} onChangeText={(updateId) => setReleaseForm((current) => ({ ...current, updateId }))} />
            </View>
            <Button title="Register Release" icon="add-circle-outline" tone="secondary" disabled={!!busyAction} onPress={() => void runAction('register-release', () => registerKnownAppRelease({ ...releaseForm, buildNumber: numberOrNull(releaseForm.buildNumber) }), 'Release registered.')} />
          </View>
        </View>
      ) : null}

      {tab === 'advertisements' ? (
        <View style={styles.sectionGap}>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>{adDraft.id ? 'Edit Announcement' : 'New Announcement'}</Text>
            <View style={[styles.columnRow, columns && styles.columnRowWide]}>
              <View style={styles.column}><Field label="English Title" value={adDraft.titleEn || ''} onChangeText={(titleEn) => setAdDraft((current) => ({ ...current, titleEn }))} /><Field label="English Message" value={adDraft.bodyEn || ''} onChangeText={(bodyEn) => setAdDraft((current) => ({ ...current, bodyEn }))} /></View>
              <View style={styles.column}><Field label="Arabic Title" value={adDraft.titleAr || ''} onChangeText={(titleAr) => setAdDraft((current) => ({ ...current, titleAr }))} /><Field label="Arabic Message" value={adDraft.bodyAr || ''} onChangeText={(bodyAr) => setAdDraft((current) => ({ ...current, bodyAr }))} /></View>
            </View>
            <View style={styles.inlineFields}>
              <Field label="Type" value={adDraft.type || ''} onChangeText={(type) => setAdDraft((current) => ({ ...current, type }))} placeholder="announcement" />
              <Field label="Platforms" value={(adDraft.platforms || []).join(', ')} onChangeText={(value) => setAdDraft((current) => ({ ...current, platforms: value.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean) }))} placeholder="ios, android, web" />
              <Field label="Priority" value={String(adDraft.priority ?? '')} onChangeText={(value) => setAdDraft((current) => ({ ...current, priority: numberOrNull(value) || 0 }))} keyboardType="numeric" />
            </View>
            <Field label="Destination URL" value={adDraft.destinationUrl || ''} onChangeText={(destinationUrl) => setAdDraft((current) => ({ ...current, destinationUrl: destinationUrl || null }))} keyboardType="url" />
            <Field label="Image URL" value={adDraft.imageUrl || ''} onChangeText={(imageUrl) => setAdDraft((current) => ({ ...current, imageUrl: imageUrl || null }))} keyboardType="url" />
            <Field label="Placements" value={(adDraft.placements || []).join(', ')} onChangeText={(value) => setAdDraft((current) => ({ ...current, placements: value.split(',').map((item) => item.trim()).filter(Boolean) }))} placeholder="dashboard, requestsMain" />
            <Field label="Roles" value={(adDraft.allowedRoles || []).join(', ')} onChangeText={(value) => setAdDraft((current) => ({ ...current, allowedRoles: value.split(',').map((item) => item.trim()).filter(Boolean) }))} placeholder="Leave empty for all roles" />
            <View style={styles.inlineFields}>
              <Field label="Starts At" value={dateInput(adDraft.startsAt)} onChangeText={(value) => setAdDraft((current) => ({ ...current, startsAt: millisOrNull(value) }))} placeholder="2026-08-03T14:00" />
              <Field label="Ends At" value={dateInput(adDraft.endsAt)} onChangeText={(value) => setAdDraft((current) => ({ ...current, endsAt: millisOrNull(value) }))} placeholder="2026-08-04T14:00" />
              <Field label="Maximum Impressions" value={String(adDraft.maximumImpressions ?? '')} onChangeText={(value) => setAdDraft((current) => ({ ...current, maximumImpressions: numberOrNull(value) }))} keyboardType="numeric" />
            </View>
            <View style={styles.switchRow}><View><Text style={styles.switchTitle}>Dismissible</Text></View><Switch value={adDraft.dismissible !== false} onValueChange={(dismissible) => setAdDraft((current) => ({ ...current, dismissible }))} /></View>
            <View style={styles.adPreview}>
              <Text style={styles.statusLabel}>PREVIEW</Text>
              <Text style={styles.listTitle}>{adDraft.titleEn || adDraft.titleAr || 'Announcement title'}</Text>
              <Text style={styles.previewBody}>{adDraft.bodyEn || adDraft.bodyAr || 'Announcement message'}</Text>
            </View>
            <View style={styles.actionRow}><Button title="Save Draft" icon="save-outline" disabled={!!busyAction} onPress={() => void runAction('save-ad', () => saveAdvertisementDraft(adDraft), 'Announcement draft saved.')} /></View>
          </View>
          {[...(snapshot?.advertisementDrafts || []), ...(snapshot?.advertisements || [])].map((advertisement) => (
            <View key={`${advertisement.status}:${advertisement.id}`} style={styles.listRow}>
              <View style={styles.listText}><Text style={styles.listTitle}>{advertisement.titleEn || advertisement.titleAr}</Text><Text style={styles.listMeta}>{advertisement.status} - Revision {advertisement.revision}</Text></View>
              <View style={styles.rowActions}>
                <Button title="Edit" icon="create-outline" tone="secondary" onPress={() => setAdDraft(advertisement)} />
                {advertisement.status === 'draft' ? <Button title="Publish" icon="cloud-upload-outline" disabled={!!busyAction} onPress={() => void runAction('publish-ad', () => publishAdvertisement(advertisement), 'Announcement published.')} /> : null}
                {advertisement.status === 'published' ? <Button title="Pause" icon="pause-outline" tone="secondary" disabled={!!busyAction} onPress={() => void runAction('pause-ad', () => setAdvertisementStatus('pause', advertisement), 'Announcement paused.')} /> : null}
                {advertisement.status === 'paused' ? <Button title="Resume" icon="play-outline" tone="secondary" disabled={!!busyAction} onPress={() => void runAction('resume-ad', () => setAdvertisementStatus('resume', advertisement), 'Announcement resumed.')} /> : null}
                {advertisement.status !== 'archived' && advertisement.status !== 'draft' ? <Button title="Archive" icon="archive-outline" tone="danger" disabled={!!busyAction} onPress={() => void runAction('archive-ad', () => setAdvertisementStatus('archive', advertisement), 'Announcement archived.')} /> : null}
              </View>
            </View>
          ))}
          {(snapshot?.advertisementHistory || []).length ? (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>Published History</Text>
              {snapshot!.advertisementHistory.map((historical) => {
                const current = (snapshot?.advertisements || []).find((item) => item.id === historical.id);
                return (
                  <View key={`${historical.id}:${historical.revision}`} style={styles.historyRow}>
                    <View style={styles.listText}><Text style={styles.listTitle}>{historical.titleEn || historical.titleAr}</Text><Text style={styles.listMeta}>Revision {historical.revision}</Text></View>
                    {current && current.revision !== historical.revision ? <Button title="Rollback" icon="return-up-back-outline" tone="danger" disabled={!!busyAction} onPress={() => void runAction('rollback-ad', () => rollbackAdvertisement(current, historical.revision), `Restored announcement revision ${historical.revision}.`)} /> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}

      {tab === 'history' ? (
        <View style={styles.sectionGap}>
          {(snapshot?.history || []).length ? snapshot!.history.map((item) => (
            <View key={item.revision} style={styles.listRow}>
              <View style={styles.listText}><Text style={styles.listTitle}>Revision {item.revision}</Text><Text style={styles.listMeta}>{modeLabel(item.mode)}</Text></View>
              <Button title="Rollback" icon="return-up-back-outline" tone="danger" disabled={!!busyAction || item.revision === runtimeRevision} onPress={() => void runAction('rollback', () => rollbackAppControlPolicy(runtimeRevision, item.revision), `Restored revision ${item.revision}.`)} />
            </View>
          )) : <View style={styles.empty}><Text style={styles.emptyTitle}>No published history</Text></View>}
        </View>
      ) : null}
    </ScrollView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { width: '100%', maxWidth: 1260, alignSelf: 'center', padding: 18, paddingTop: 10, paddingBottom: 60 },
  heroRefresh: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  titleBlock: { flex: 1, minWidth: 0 },
  kicker: { color: colors.coral, fontSize: 10, fontWeight: '900' },
  title: { color: colors.text, fontSize: 25, fontWeight: '900', marginTop: 3 },
  subtitle: { color: colors.mutedText, fontSize: 13, lineHeight: 19, marginTop: 4 },
  tabs: { flexDirection: 'row', alignSelf: 'flex-start', gap: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 19, padding: 5, marginTop: 16 },
  tab: { minHeight: 42, justifyContent: 'center', borderRadius: 15, paddingHorizontal: 15 },
  tabActive: { backgroundColor: colors.navy },
  tabText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  tabTextActive: { color: '#FFFFFF' },
  sectionGap: { gap: 14, marginTop: 16 },
  statusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statusCard: { minWidth: 180, flexGrow: 1, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, padding: 16 },
  statusLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900' },
  statusValue: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 6 },
  panel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 22, padding: 17, gap: 13 },
  panelTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  policyHint: { color: colors.mutedText, fontSize: 10.5, lineHeight: 16 },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  segment: { minHeight: 42, justifyContent: 'center', backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 14, paddingHorizontal: 13 },
  segmentActive: { backgroundColor: colors.coralSoft, borderColor: colors.coral },
  segmentText: { color: colors.mutedText, fontSize: 11, fontWeight: '800' },
  segmentTextActive: { color: colors.text },
  columnRow: { gap: 14 },
  columnRowWide: { flexDirection: 'row' },
  column: { flex: 1, minWidth: 0 },
  field: { flex: 1, minWidth: 150, gap: 5 },
  label: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  input: { minHeight: 48, width: '100%', color: colors.text, fontSize: 13.5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 15, paddingHorizontal: 13, outlineStyle: 'none' } as any,
  inlineFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  switchRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.lightBorder, paddingVertical: 6 },
  switchTitle: { color: colors.text, fontSize: 12, fontWeight: '900' },
  switchSub: { color: colors.mutedText, fontSize: 10, marginTop: 2 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.navy, borderRadius: 15, paddingHorizontal: 14 },
  buttonSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  buttonDanger: { backgroundColor: '#B83C38' },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  buttonTextSecondary: { color: colors.text },
  feedback: { backgroundColor: '#E5F5ED', borderWidth: 1, borderColor: '#9CCDB4', borderRadius: 18, padding: 13, marginTop: 14 },
  feedbackError: { backgroundColor: '#FDECEB', borderColor: '#E6AAA6' },
  feedbackWarning: { backgroundColor: '#FFF4D6', borderColor: '#E7C868' },
  feedbackText: { color: colors.text, fontSize: 12, fontWeight: '800', lineHeight: 18 },
  listRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, padding: 15 },
  listText: { flex: 1, minWidth: 180 },
  listTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  listMeta: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 3, textTransform: 'capitalize' },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  empty: { minHeight: 150, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 22 },
  emptyTitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  adPreview: { borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream2, borderRadius: 18, padding: 13, gap: 6 },
  previewBody: { color: colors.mutedText, fontSize: 11, lineHeight: 17 },
  historyRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 10 },
  stateScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: colors.cream },
  stateTitle: { color: colors.text, fontSize: 23, fontWeight: '900' },
  stateText: { color: colors.mutedText, fontSize: 13, textAlign: 'center' },
});
