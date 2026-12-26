import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

import { useAppSession } from '../session/AppSessionContext';
import { colors } from '../theme';
import { useAppControlRuntime } from './AppControlRuntimeProvider';
import { loadPublishedRuntimeAdvertisements } from './appControlService';
import type { AppControlAdvertisement } from './appControlTypes';
import { isEligibleInternalAnnouncement, selectRoutedAdvertisementIds, sortInternalAnnouncements } from './internalAnnouncementCore';

type DisplayState = 'loading' | 'hidden' | 'visible';

function platformKey() {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

function localStateKey(accountKey: string, advertisement: AppControlAdvertisement) {
  return `dutysync:internal-announcement:v1:${accountKey}:${advertisement.id}:${advertisement.revision}`;
}

function safeHttpsUrl(value: unknown) {
  const clean = String(value || '').trim();
  return /^https:\/\//i.test(clean) ? clean : '';
}

export default function InternalAnnouncementBanner({ placement }: { placement: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.announcement);
  const styles = appearance.styles;
  const session = useAppSession();
  const runtime = useAppControlRuntime();
  const accountKey = String(session.authUid || '').trim();
  const role = String(session.viewerCanonicalRole || session.canonicalRole || '').trim().toLowerCase();
  const platform = platformKey();
  const routingRevision = Number(runtime.policy?.advertisementRoutingRevision || 0);
  const ids = useMemo(
    () => selectRoutedAdvertisementIds(runtime.policy, role),
    [role, runtime.policy],
  );
  const [advertisement, setAdvertisement] = useState<AppControlAdvertisement | null>(null);
  const [displayState, setDisplayState] = useState<DisplayState>('hidden');
  const [imageFailed, setImageFailed] = useState(false);
  const requestRef = useRef(0);
  const impressionRef = useRef('');

  useEffect(() => {
    const requestId = ++requestRef.current;
    setAdvertisement(null);
    setDisplayState(ids.length ? 'loading' : 'hidden');
    setImageFailed(false);
    impressionRef.current = '';
    if (!accountKey || !role || !routingRevision || !ids.length || session.verificationStatus !== 'verified') return;

    let active = true;
    void (async () => {
      const rows = await loadPublishedRuntimeAdvertisements({ accountKey, role, platform, routingRevision, advertisementIds: ids });
      if (!active || requestId !== requestRef.current) return;
      const now = Date.now();
      const candidates = sortInternalAnnouncements(rows.filter((row) => isEligibleInternalAnnouncement(row, { role, platform, placement, now })));
      for (const candidate of candidates) {
        if (session.isViewAsActive) {
          setAdvertisement(candidate);
          setDisplayState('visible');
          return;
        }
        const raw = await AsyncStorage.getItem(localStateKey(accountKey, candidate)).catch(() => null);
        if (!active || requestId !== requestRef.current) return;
        let local = { dismissed: false, impressions: 0 };
        try {
          const parsed = raw ? JSON.parse(raw) : null;
          local = { dismissed: parsed?.dismissed === true, impressions: Number(parsed?.impressions || 0) };
        } catch {
          local = { dismissed: false, impressions: 0 };
        }
        const maximum = Number(candidate.maximumImpressions || 0);
        if (local.dismissed || (maximum > 0 && local.impressions >= maximum)) continue;
        setAdvertisement(candidate);
        setDisplayState('visible');
        return;
      }
      setDisplayState('hidden');
    })();
    return () => {
      active = false;
    };
  }, [accountKey, ids, placement, platform, role, routingRevision, session.isViewAsActive, session.verificationStatus]);

  useEffect(() => {
    if (session.isViewAsActive || !advertisement || displayState !== 'visible') return;
    const impressionKey = localStateKey(accountKey, advertisement);
    if (impressionRef.current === impressionKey) return;
    impressionRef.current = impressionKey;
    void AsyncStorage.getItem(impressionKey).then((raw) => {
      let value = { dismissed: false, impressions: 0 };
      try {
        const parsed = raw ? JSON.parse(raw) : null;
        value = { dismissed: parsed?.dismissed === true, impressions: Number(parsed?.impressions || 0) };
      } catch {
        value = { dismissed: false, impressions: 0 };
      }
      return AsyncStorage.setItem(impressionKey, JSON.stringify({ ...value, impressions: value.impressions + 1 }));
    }).catch(() => null);
  }, [accountKey, advertisement, displayState, session.isViewAsActive]);

  if (displayState !== 'visible' || !advertisement) return null;
  const title = advertisement.titleEn || advertisement.titleAr;
  const body = advertisement.bodyEn || advertisement.bodyAr;
  const imageUrl = safeHttpsUrl(advertisement.imageUrl);
  const destinationUrl = safeHttpsUrl(advertisement.destinationUrl);

  async function dismiss() {
    if (!advertisement) return;
    setDisplayState('hidden');
    if (session.isViewAsActive) return;
    const key = localStateKey(accountKey, advertisement);
    const raw = await AsyncStorage.getItem(key).catch(() => null);
    let impressions = 0;
    try {
      impressions = Number(raw ? JSON.parse(raw)?.impressions || 0 : 0);
    } catch {
      impressions = 0;
    }
    await AsyncStorage.setItem(key, JSON.stringify({ dismissed: true, impressions })).catch(() => null);
  }

  return (
    <View style={styles.banner}>
      {imageUrl && !imageFailed ? <Image source={{ uri: imageUrl }} resizeMode="cover" style={styles.image} onError={() => setImageFailed(true)} /> : null}
      <View style={styles.copy}>
        <Text style={styles.label}>{advertisement.type === 'announcement' ? 'Announcement' : 'DutySync'}</Text>
        <Text style={styles.title}>{title}</Text>
        {body ? <Text numberOfLines={3} style={styles.body}>{body}</Text> : null}
      </View>
      {destinationUrl ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(destinationUrl).catch(() => null)} style={styles.openButton}>
          <Ionicons name="open-outline" size={17} color="#FFFFFF" />
          <Text style={styles.openText}>Open</Text>
        </Pressable>
      ) : null}
      {advertisement.dismissible ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss announcement" onPress={() => void dismiss()} style={styles.dismissButton}>
          <Ionicons name="close" size={20} color={appearance.color(colors.text, 'text')} />
        </Pressable>
      ) : null}
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  banner: { width: '100%', marginTop: 8, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, padding: 11, overflow: 'hidden' },
  image: { width: 64, height: 64, borderRadius: 6, backgroundColor: colors.cream2 },
  copy: { flex: 1, minWidth: 0 },
  label: { color: colors.coral, fontSize: 9, fontWeight: '900', textTransform: 'uppercase' },
  title: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2 },
  body: { color: colors.mutedText, fontSize: 11, lineHeight: 16, marginTop: 3 },
  openButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.navy, borderRadius: 7, paddingHorizontal: 11 },
  openText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  dismissButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
