import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, FieldRow } from './DutySyncUI';
import { useAppSession } from './session/AppSessionContext';
import {
  formatEducationalDate,
  formatEducationalTime,
  getEducationalSessionQr,
  regenerateEducationalSessionQr,
  shareEducationalSessionQr,
} from './educationalActivities/educationalActivityService';
import {
  EducationalActivity,
  EducationalSession,
} from './educationalActivities/educationalActivityTypes';
import EducationalQrCode from './educationalActivities/EducationalQrCode';
import {
  EducationalButton,
  EducationalErrorState,
  EducationalLoading,
  useEducationalStyles,
} from './educationalActivities/EducationalActivitiesUI';

export default function EducationalActivityQrDisplayScreen({ navigation, route }: any) {
  const educationalStyles = useEducationalStyles();
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const sessionId = String(route?.params?.sessionId || '');
  const [payload, setPayload] = useState('');
  const [activity, setActivity] = useState<EducationalActivity | null>(null);
  const [session, setSession] = useState<EducationalSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    getEducationalSessionQr(sessionId, user)
      .then((result) => {
        setPayload(result.qrPayload);
        setActivity(result.activity);
        setSession(result.session);
      })
      .catch((loadError) => { console.log('Educational QR load error:', loadError); setError('Could not open this QR code. Please try again.'); })
      .finally(() => setLoading(false));
  }, [sessionId]);

  useEffect(() => { load(); }, [load]);

  function confirmRegenerate() {
    Alert.alert('Replace QR code?', 'The current QR code will stop working.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Replace',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            const result = await regenerateEducationalSessionQr(sessionId, user);
            setPayload(result.qrPayload);
            setActivity(result.activity);
            setSession(result.session);
            Alert.alert('QR code replaced');
          } catch (replaceError: any) {
            Alert.alert('Could not replace QR code', 'Please try again.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  async function shareQr() {
    if (!activity || !session) return;
    if (user?.isDemo) {
      Alert.alert('QR ready', 'Demo sharing is simulated.');
      return;
    }
    setBusy(true);
    try {
      const shared = await shareEducationalSessionQr(payload, {
        activityTitle: activity.title,
        sessionLabel: `${formatEducationalDate(session.startsAt)} · ${formatEducationalTime(session.startsAt)} - ${formatEducationalTime(session.endsAt)}`,
      });
      if (!shared) Alert.alert('Sharing unavailable', 'Full-screen QR display remains available.');
    } catch (shareError: any) {
      Alert.alert('Could not share QR code', 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={educationalStyles.scroll}>
        <AppHeader
          title="Session QR"
          subtitle="Attendance"
          user={user}
          navigation={navigation}
          backFallback={{
            name: 'EducationalActivityManagementDetails',
            params: { user, activityId: activity?.id || '' },
          }}
          showBack
        />
        {loading ? <EducationalLoading /> : !!error ? (
          <EducationalErrorState message={error} onRetry={load} />
        ) : (
          <View style={educationalStyles.panel}>
            {!!activity && <FieldRow label="Activity" value={activity.title} />}
            {!!session && <FieldRow label="Session Date" value={formatEducationalDate(session.startsAt)} />}
            {!!session && <FieldRow label="Start" value={formatEducationalTime(session.startsAt)} />}
            {!!session && <FieldRow label="End" value={formatEducationalTime(session.endsAt)} />}
            {!!session && (
              <FieldRow
                label="Delivery"
                value={session.deliveryMode === 'blended' ? 'Blended' : session.deliveryMode === 'online' ? 'Online' : 'Physical'}
              />
            )}
            {!!session?.location && <FieldRow label="Location" value={session.location} />}
            {!!session && <FieldRow
              label="Attendance"
              value={session.attendancePolicy === 'fixed_time_window'
                ? `Fixed window: ${session.attendanceOpenMinutesBefore || 0} min before to ${session.attendanceCloseMinutesAfter || 0} min after start`
                : session.attendanceOpen ? 'Open' : 'Closed'}
            />}
            <EducationalQrCode value={payload} size={280} />
            <View style={{ height: 18 }} />
            <EducationalButton
              title="Share QR"
              icon="share-outline"
              onPress={() => void shareQr()}
              disabled={busy || !activity || !session}
            />
            <EducationalButton title="Replace QR Code" icon="refresh-outline" onPress={confirmRegenerate} disabled={busy} secondary />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
