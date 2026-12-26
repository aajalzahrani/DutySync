import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import { adaptPremiumAlertTone } from '../appearance/premiumAlertAppearance';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';

export type DutySyncModalAlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

export type DutySyncModalAlertOptions = {
  cancelable?: boolean;
  onDismiss?: () => void;
  tone?: 'success' | 'danger' | 'warning' | 'info' | 'decision';
};

type AlertToneName = NonNullable<DutySyncModalAlertOptions['tone']>;

type AlertState = {
  title: string;
  message: string;
  buttons: DutySyncModalAlertButton[];
  options: DutySyncModalAlertOptions;
  optionsProvided: boolean;
  tone: AlertToneName;
};

type Tone = {
  name: AlertToneName;
  label: string;
  icon: string;
  background: string;
  foreground: string;
  border: string;
};

const TONES: Record<AlertToneName, Tone> = {
  success: { name: 'success', label: 'SUCCESS', icon: 'checkmark-circle-outline', background: '#E8F6EE', foreground: '#2B7655', border: '#CBE8D8' },
  danger: { name: 'danger', label: 'ATTENTION', icon: 'warning-outline', background: '#FFEAE7', foreground: '#B83A34', border: '#F5C8C3' },
  warning: { name: 'warning', label: 'CHECK DETAILS', icon: 'alert-circle-outline', background: '#FFF3DF', foreground: '#9B5500', border: '#F3D7AA' },
  info: { name: 'info', label: 'DUTYSYNC NOTICE', icon: 'information-circle-outline', background: '#E7F6FD', foreground: '#236887', border: '#C8E8F5' },
  decision: { name: 'decision', label: 'CONFIRM ACTION', icon: 'options-outline', background: '#EEEAFE', foreground: '#6651C7', border: '#DCD5F7' },
};

/**
 * DutySync-styled alert for content already hosted inside a React Native Modal.
 * It deliberately renders as an in-tree absolute overlay rather than opening a
 * second native Modal. This keeps iOS presentation order stable while matching
 * the visual language used by AppAlertProvider.
 */
export function useDutySyncModalAlert() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.modalAlert);
  const styles = appearance.styles;
  const [state, setState] = useState<AlertState | null>(null);

  const showAlert = useCallback((title: string, message = '', buttons?: DutySyncModalAlertButton[], options?: DutySyncModalAlertOptions) => {
    const normalizedButtons = normalizeButtons(buttons);
    const normalizedTitle = String(title || 'DutySync');
    const normalizedMessage = String(message || '');
    const normalizedOptions = options || {};
    setState({
      title: normalizedTitle,
      message: normalizedMessage,
      buttons: normalizedButtons,
      options: normalizedOptions,
      optionsProvided: options !== undefined,
      tone: normalizedOptions.tone || inferTone(normalizedTitle, normalizedMessage, normalizedButtons),
    });
  }, []);

  const dismiss = useCallback(() => setState(null), []);

  const element = useMemo(() => {
    if (!state) return null;
    const tone = adaptPremiumAlertTone(TONES[state.tone], appearance.palette, appearance.resolved);
    const primaryIndex = getPrimaryButtonIndex(state.buttons);
    const stackActions = state.buttons.length > 2;
    const splitActions = state.buttons.length === 2;
    const dismissMode = getDismissMode(state.optionsProvided, state.options.cancelable);

    function finish(button?: DutySyncModalAlertButton, dismissed = false) {
      setState(null);
      setTimeout(() => {
        if (dismissed) state.options.onDismiss?.();
        else button?.onPress?.();
      }, 0);
    }

    function dismissFromBackdrop() {
      if (dismissMode !== 'explicit') return;
      finish(undefined, true);
    }

    return (
      <View style={styles.overlay} accessibilityViewIsModal importantForAccessibility="yes">
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismissMode === 'explicit' ? dismissFromBackdrop : () => {}}
          accessible={false}
        />
        <SafeAreaView style={styles.safe} edges={['top', 'bottom']} pointerEvents="box-none">
          <View style={styles.card}>
            <View style={styles.accentRail}><View style={[styles.accentRailFill, { backgroundColor: tone.foreground }]} /></View>

            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false} bounces={false}>
              <View style={styles.headerRow}>
                <View style={[styles.visualStage, { backgroundColor: tone.background, borderColor: tone.border }]}>
                  <View style={[styles.visualOrbLarge, { borderColor: tone.border }]} />
                  <View style={[styles.visualOrbSmall, { backgroundColor: tone.foreground }]} />
                  <View style={[styles.iconWrap, { borderColor: tone.border }]}>
                    <Ionicons name={tone.icon as any} size={29} color={tone.foreground} />
                  </View>
                  <View style={[styles.signalChip, { borderColor: tone.border }]}>
                    <View style={[styles.signalDot, { backgroundColor: tone.foreground }]} />
                    <View style={styles.signalLine} />
                  </View>
                </View>

                <View style={styles.headingCopy}>
                  <Text style={[styles.kicker, { color: tone.foreground }]}>{tone.label}</Text>
                  <Text style={styles.title}>{state.title}</Text>
                </View>
              </View>

              {!!state.message && <Text style={styles.message}>{state.message}</Text>}
            </ScrollView>

            <View style={[styles.actions, stackActions && styles.actionsStacked]}>
              {state.buttons.map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                const primary = !cancel && !destructive && index === primaryIndex;
                return (
                  <TouchableOpacity
                    key={`${button.text || 'OK'}_${index}`}
                    style={[
                      styles.button,
                      splitActions && styles.buttonFlexible,
                      stackActions && styles.buttonStacked,
                      primary && styles.primaryButton,
                      primary && tone.name === 'success' && styles.successPrimaryButton,
                      destructive && styles.destructiveButton,
                      cancel && styles.cancelButton,
                    ]}
                    onPress={() => finish(button)}
                    activeOpacity={0.86}
                    accessibilityRole="button"
                    accessibilityLabel={button.text || 'OK'}
                  >
                    <Text style={[
                      styles.buttonText,
                      primary && styles.primaryText,
                      destructive && styles.destructiveText,
                      cancel && styles.cancelText,
                    ]}>{button.text || 'OK'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </SafeAreaView>
      </View>
    );
  }, [state, appearance]);

  return { showAlert, dismiss, visible: !!state, element };
}

function getDismissMode(optionsProvided: boolean, cancelable?: boolean): 'legacy' | 'blocked' | 'explicit' {
  if (!optionsProvided) return 'legacy';
  return cancelable === true ? 'explicit' : 'blocked';
}

function normalizeButtons(buttons?: DutySyncModalAlertButton[]) {
  if (!buttons || !buttons.length) return [{ text: 'OK', style: 'default' as const }];
  return buttons.map((button) => ({ text: button.text || 'OK', onPress: button.onPress, style: button.style || 'default' }));
}

function getPrimaryButtonIndex(buttons: DutySyncModalAlertButton[]) {
  for (let index = buttons.length - 1; index >= 0; index -= 1) {
    if (buttons[index].style !== 'cancel' && buttons[index].style !== 'destructive') return index;
  }
  return -1;
}

function inferTone(title: string, message: string, buttons: DutySyncModalAlertButton[]): AlertToneName {
  if (buttons.some((button) => button.style === 'destructive')) return 'danger';
  const normalizedTitle = title.trim().toLowerCase();
  const normalizedMessage = message.trim().toLowerCase();
  const content = `${normalizedTitle} ${normalizedMessage}`.trim();

  if (/\b(error|failed|failure|could not|unable|permission denied|sign in required|session expired)\b/.test(content)) return 'danger';
  if (buttons.length > 1) return 'decision';
  if (
    /\b(not allowed|missing|required|invalid|warning|unavailable|not available|no longer available|closed|limited|limit|not found|nothing|no results|no changes?|already|read-only|inactive|not started|mismatch|weak password|permission needed|cannot|can't|blocked|expired|duplicate|multiple matches|no working|empty file)\b/.test(content)
    || /\b(needed|needs)\b/.test(normalizedTitle)
    || /^(complete|select|choose|enter|fix|add|review|check)\b/.test(normalizedTitle)
  ) return 'warning';
  if (
    /\b(success|successful|saved|submitted|sent|approved|confirmed|updated|imported|published|ready|done|complete|completed|resent|connected|loaded|restored|refreshed|exported|uploaded|processed|created|deleted|removed|replaced|reset|applied|cancelled|canceled|withdrawn|retired|requested|added|checked)\b/.test(normalizedTitle)
    && !/^complete\b/.test(normalizedTitle)
    && !/\b(later|limited|changed|changes requested|requested changes)\b/.test(normalizedTitle)
  ) return 'success';
  if (/\b(rejected|review needed|review required|needs review|check details)\b/.test(content)) return 'warning';
  return 'info';
}

const baseReviewedStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: 'rgba(6,27,53,0.64)',
    justifyContent: 'center',
  },
  safe: { width: '100%', paddingHorizontal: 20, paddingVertical: 24, justifyContent: 'center' },
  card: {
    width: '100%', maxWidth: 500, maxHeight: '100%', alignSelf: 'center', backgroundColor: '#FFFDFC', borderRadius: 30,
    borderWidth: 1, borderColor: 'rgba(16,33,61,0.10)', padding: 18, overflow: 'hidden', ...shadow.soft,
  },
  accentRail: { position: 'absolute', top: 0, left: 30, right: 30, height: 3, borderBottomLeftRadius: 999, borderBottomRightRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(16,33,61,0.04)' },
  accentRailFill: { flex: 1, opacity: 0.9 },
  bodyScroll: { flexShrink: 1 },
  bodyContent: { flexGrow: 0, paddingTop: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  visualStage: { width: 78, height: 78, borderRadius: 25, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  visualOrbLarge: { position: 'absolute', width: 72, height: 72, borderRadius: 999, borderWidth: 1, right: -32, top: -28, opacity: 0.95 },
  visualOrbSmall: { position: 'absolute', width: 8, height: 8, borderRadius: 999, left: 11, top: 12, opacity: 0.82 },
  iconWrap: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.86)', borderWidth: 1 },
  signalChip: { position: 'absolute', right: 7, bottom: 7, width: 26, height: 16, borderRadius: 999, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.94)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  signalDot: { width: 5, height: 5, borderRadius: 999 },
  signalLine: { width: 8, height: 2, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.18)' },
  headingCopy: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.9, marginBottom: 4 },
  title: { color: colors.navy, fontSize: 21, lineHeight: 27, fontWeight: '900', letterSpacing: -0.35 },
  message: { color: colors.mutedText, fontSize: 13.5, lineHeight: 20, fontWeight: '700', marginTop: 15 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 18 },
  actionsStacked: { flexDirection: 'column' },
  button: { minHeight: 48, minWidth: 104, alignItems: 'center', justifyContent: 'center', borderRadius: 15, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 15 },
  buttonFlexible: { flex: 1 },
  buttonStacked: { width: '100%' },
  primaryButton: { backgroundColor: colors.navy, borderColor: colors.navy },
  successPrimaryButton: { backgroundColor: colors.sage, borderColor: colors.sage },
  destructiveButton: { backgroundColor: '#9F303A', borderColor: '#9F303A' },
  cancelButton: { backgroundColor: '#F4F1ED', borderColor: '#E4DED6' },
  buttonText: { color: colors.navy, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  primaryText: { color: '#FFFFFF' },
  destructiveText: { color: '#FFFFFF' },
  cancelText: { color: colors.mutedText },
});
