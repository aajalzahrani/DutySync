import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutRectangle,
} from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

import { colors } from '../../theme';
import {
  EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID,
  type EventDiagnosticAction,
  type EventDiagnosticRecorder,
  type EventDiagnosticTraceEntry,
} from '../eventDiagnostics';

type DiagnosticLayouts = Record<string, LayoutRectangle>;

type Props = {
  enabled: boolean;
  visible: boolean;
  selectedEventId: string;
  eventStatus: string;
  canReview: boolean;
  canCancel: boolean;
  actionInProgress: boolean;
  currentAction: EventDiagnosticAction;
  actionGuardActive: boolean;
  pendingAction: EventDiagnosticAction;
  screenMounted: boolean;
  probeCount: number;
  screen: { width: number; height: number };
  insets: { top: number; right: number; bottom: number; left: number };
  layouts: DiagnosticLayouts;
  trace: EventDiagnosticTraceEntry[];
  onTrace: EventDiagnosticRecorder;
  onDisable: () => void;
};

function bool(value: boolean) {
  return value ? 'YES' : 'NO';
}

function rect(value?: LayoutRectangle) {
  if (!value) return 'not measured';
  return `x${Math.round(value.x)} y${Math.round(value.y)} w${Math.round(value.width)} h${Math.round(value.height)}`;
}

function sanitizeUpdateLogMessage(value: unknown) {
  return String(value || '')
    .replace(/(authorization|token|password|secret|credential)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .slice(0, 240);
}

export function EventDetailsDiagnosticsPanel(props: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventDiagnostics);
  const styles = appearance.styles;
  const [heartbeat, setHeartbeat] = useState({ count: 0, at: '' });
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [updateLogs, setUpdateLogs] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const traceRef = useRef(props.onTrace);
  const backgroundSeenRef = useRef(false);

  useEffect(() => {
    traceRef.current = props.onTrace;
  }, [props.onTrace]);

  useEffect(() => {
    if (!props.enabled || !props.visible) return;
    setHeartbeat({ count: 0, at: new Date().toISOString() });
    traceRef.current('heartbeat started');
    const interval = setInterval(() => {
      setHeartbeat((current) => ({ count: current.count + 1, at: new Date().toISOString() }));
    }, 1000);
    return () => {
      clearInterval(interval);
      traceRef.current('heartbeat stopped');
    };
  }, [props.enabled, props.visible]);

  useEffect(() => {
    if (!props.enabled || !props.visible) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardVisible(true);
      traceRef.current('keyboard shown');
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardVisible(false);
      traceRef.current('keyboard hidden');
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [props.enabled, props.visible]);

  useEffect(() => {
    if (!props.enabled || !props.visible) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      if (nextState === 'active') {
        traceRef.current('app became active');
        if (backgroundSeenRef.current) {
          traceRef.current('modal reopened after backgrounding');
          backgroundSeenRef.current = false;
        }
      } else if (nextState === 'background') {
        backgroundSeenRef.current = true;
        traceRef.current('app entered background');
      } else {
        traceRef.current('app became inactive');
      }
    });
    return () => subscription.remove();
  }, [props.enabled, props.visible]);

  const counters = useMemo(() => {
    const result: Record<string, { count: number; at: string }> = {};
    props.trace.forEach((entry) => {
      if (!entry.event.includes('touchStart') && !entry.event.includes('onPress')) return;
      const current = result[entry.event] || { count: 0, at: '' };
      result[entry.event] = { count: current.count + 1, at: entry.at };
    });
    return result;
  }, [props.trace]);

  if (!props.enabled) return null;

  const updateId = Updates.updateId || 'null';
  const updateMatches = updateId === EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID;
  const applicationVersion = String(Constants.expoConfig?.version || Application.nativeApplicationVersion || 'unknown');
  const nativeBuildVersion = String(Application.nativeBuildVersion || 'unknown');

  async function readUpdateLogs() {
    if (logsLoading) return;
    setLogsLoading(true);
    props.onTrace('expo-updates logs requested');
    try {
      const entries = await Updates.readLogEntriesAsync(24 * 60 * 60 * 1000);
      const relevant = entries
        .filter((entry) => ['warn', 'error', 'fatal'].includes(String(entry.level || '').toLowerCase()))
        .sort((left, right) => right.timestamp - left.timestamp)
        .slice(0, 8)
        .map((entry) => `${new Date(entry.timestamp).toISOString()} ${entry.level}/${entry.code}: ${sanitizeUpdateLogMessage(entry.message)}`);
      setUpdateLogs(relevant.length ? relevant : ['No expo-updates warnings or errors in the last 24 hours.']);
      props.onTrace('expo-updates logs loaded', `${relevant.length} relevant`);
    } catch {
      setUpdateLogs(['Could not read expo-updates logs.']);
      props.onTrace('expo-updates logs failed');
    } finally {
      setLogsLoading(false);
    }
  }

  const touchLines = Object.entries(counters)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}: ${value.count} @ ${value.at || '-'}`);

  return (
    <View style={styles.panel} testID="event-diagnostics-panel">
      <View pointerEvents="none" testID="event-diagnostics-text-layer">
        <Text style={styles.heading}>Event Touch Diagnostics</Text>
        <Text style={styles.line}>Expected update: {EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID}</Text>
        <Text style={[styles.line, updateMatches ? styles.good : styles.bad]}>Running update: {updateId} | MATCH {bool(updateMatches)}</Text>
        <Text style={styles.line}>Runtime: {Updates.runtimeVersion || 'null'} | Channel: {Updates.channel || 'null'}</Text>
        <Text style={styles.line}>Embedded: {bool(Updates.isEmbeddedLaunch)} | Updates enabled: {bool(Updates.isEnabled)}</Text>
        <Text style={styles.line}>App version: {applicationVersion} | Native build: {nativeBuildVersion}</Text>
        <Text style={styles.line}>Screen: {Math.round(props.screen.width)}x{Math.round(props.screen.height)}</Text>
        <Text style={styles.line}>Insets: T{props.insets.top} R{props.insets.right} B{props.insets.bottom} L{props.insets.left}</Text>
        <Text style={styles.subheading}>State</Text>
        <Text style={styles.line}>Modal visible: {bool(props.visible)} | Screen mounted: {bool(props.screenMounted)}</Text>
        <Text style={styles.line}>Event: {props.selectedEventId || 'none'} | Status: {props.eventStatus || 'none'}</Text>
        <Text style={styles.line}>Review permission: {bool(props.canReview)} | Cancel permission: {bool(props.canCancel)}</Text>
        <Text style={styles.line}>Loading: {bool(props.actionInProgress)} | Guard: {bool(props.actionGuardActive)}</Text>
        <Text style={styles.line}>Current action: {props.currentAction || 'none'} | Confirmation: {props.pendingAction || 'none'}</Text>
        <Text style={styles.line}>Approve disabled: {bool(!props.canReview || props.actionInProgress)}</Text>
        <Text style={styles.line}>Reject disabled: {bool(!props.canReview || props.actionInProgress)}</Text>
        <Text style={styles.line}>Cancel disabled: {bool(!props.canCancel || props.actionInProgress)}</Text>
        <Text style={styles.line}>Touch Probe: {props.probeCount} | Heartbeat: {heartbeat.count} @ {heartbeat.at || '-'}</Text>
        <Text style={styles.line}>Keyboard: {keyboardVisible ? 'shown' : 'hidden'} | AppState: {appState}</Text>
        <Text style={styles.subheading}>Layouts</Text>
        {['modalContainer', 'sheet', 'scrollView', 'scrollContent', 'footer', 'approveButton', 'rejectButton', 'cancelButton', 'confirmationOverlay', 'confirmationButton', 'confirmationCancelButton'].map((key) => (
          <Text key={key} style={styles.line}>{key}: {rect(props.layouts[key])}</Text>
        ))}
        <Text style={styles.line}>loadingOverlay: not mounted (indicators are inline)</Text>
        <Text style={styles.subheading}>Touch Counters</Text>
        {(touchLines.length ? touchLines : ['No touch events recorded.']).map((line) => <Text key={line} style={styles.line}>{line}</Text>)}
        <Text style={styles.subheading}>Trace</Text>
        {props.trace.slice(-40).map((entry) => (
          <Text key={entry.sequence} style={styles.trace}>
            {entry.sequence}. {entry.at} {entry.action ? `[${entry.action}] ` : ''}{entry.event}{entry.detail ? ` | ${entry.detail}` : ''}
          </Text>
        ))}
        <Text style={styles.subheading}>Expo Updates Logs</Text>
        {(updateLogs.length ? updateLogs : ['Not loaded.']).map((line, index) => <Text key={`${index}-${line}`} style={styles.line}>{line}</Text>)}
      </View>
      <View style={styles.controls}>
        <Pressable style={styles.controlButton} onPress={() => void readUpdateLogs()} disabled={logsLoading} testID="event-diagnostics-read-update-logs">
          <Text style={styles.controlText}>{logsLoading ? 'Reading...' : 'Read Update Logs'}</Text>
        </Pressable>
        <Pressable style={styles.controlButton} onPress={props.onDisable} testID="event-diagnostics-disable">
          <Text style={styles.controlText}>Hide Diagnostics</Text>
        </Pressable>
      </View>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: colors.coral, backgroundColor: '#fff', borderRadius: 8, padding: 10, marginBottom: 12 },
  heading: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 6 },
  subheading: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 8, marginBottom: 3 },
  line: { color: colors.text, fontSize: 10, lineHeight: 14, fontWeight: '700' },
  trace: { color: colors.text, fontSize: 9, lineHeight: 13, fontFamily: 'monospace' },
  good: { color: colors.sage },
  bad: { color: colors.red },
  controls: { flexDirection: 'row', gap: 8, marginTop: 10 },
  controlButton: { flex: 1, minHeight: 42, borderRadius: 8, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  controlText: { color: '#fff', fontSize: 11, fontWeight: '900', textAlign: 'center' },
});
