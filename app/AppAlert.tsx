import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { adaptPremiumAlertStyles, adaptPremiumAlertTone } from './appearance/premiumAlertAppearance';

type AlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

type AlertToneName = 'success' | 'danger' | 'warning' | 'info' | 'decision';

type AlertOptions = {
  cancelable?: boolean;
  onDismiss?: () => void;
  tone?: AlertToneName;
};

type AlertState = {
  title: string;
  message: string;
  buttons: AlertButton[];
  options: AlertOptions;
  optionsProvided: boolean;
  tone: AlertToneName;
};

type AlertContextValue = {
  showAlert: (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) => void;
};

type Tone = {
  name: AlertToneName;
  label: string;
  icon: string;
  background: string;
  foreground: string;
  border: string;
};

const AlertContext = createContext<AlertContextValue | null>(null);

// Keep an immutable reference to React Native's native Alert before
// AppAlertProvider replaces Alert.alert with DutySync's custom modal.
// Native alerts can safely be presented above an already-open RN Modal.
const systemAlert = Alert.alert.bind(Alert);

export function showSystemAlert(
  title: string,
  message?: string,
  buttons?: AlertButton[],
  options?: AlertOptions,
) {
  systemAlert(title, message, buttons as any, options as any);
}

const TONES: Record<AlertToneName, Tone> = {
  success: {
    name: 'success',
    label: 'SUCCESS',
    icon: 'checkmark-circle-outline',
    background: '#E8F6EE',
    foreground: '#2B7655',
    border: '#CBE8D8',
  },
  danger: {
    name: 'danger',
    label: 'ATTENTION',
    icon: 'warning-outline',
    background: '#FFEAE7',
    foreground: '#B83A34',
    border: '#F5C8C3',
  },
  warning: {
    name: 'warning',
    label: 'CHECK DETAILS',
    icon: 'alert-circle-outline',
    background: '#FFF3DF',
    foreground: '#9B5500',
    border: '#F3D7AA',
  },
  info: {
    name: 'info',
    label: 'DUTYSYNC NOTICE',
    icon: 'information-circle-outline',
    background: '#E7F6FD',
    foreground: '#236887',
    border: '#C8E8F5',
  },
  decision: {
    name: 'decision',
    label: 'CONFIRM ACTION',
    icon: 'options-outline',
    background: '#EEEAFE',
    foreground: '#6651C7',
    border: '#DCD5F7',
  },
};

export function useAppAlert() {
  const value = useContext(AlertContext);
  if (!value) {
    return {
      showAlert: (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) =>
        showSystemAlert(title, message, buttons, options),
    };
  }
  return value;
}

export function AppAlertProvider({ children }: { children: React.ReactNode }) {
  const { palette, resolved } = usePremiumAppearance();
  const s = useMemo(() => adaptPremiumAlertStyles(baseStyles, palette, resolved), [palette, resolved]);
  const [state, setState] = useState<AlertState | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const pendingDismiss = useRef<(() => void) | null>(null);
  const closingRef = useRef(false);

  const showAlert = useCallback((title: string, message = '', buttons?: AlertButton[], options?: AlertOptions) => {
    const normalizedButtons = normalizeButtons(buttons);
    const normalizedTitle = String(title || 'DutySync');
    const normalizedMessage = String(message || '');
    const normalizedOptions = options || {};
    closingRef.current = false;
    pendingAction.current = null;
    pendingDismiss.current = null;
    setState({
      title: normalizedTitle,
      message: normalizedMessage,
      buttons: normalizedButtons,
      options: normalizedOptions,
      optionsProvided: options !== undefined,
      tone: normalizedOptions.tone || inferTone(normalizedTitle, normalizedMessage, normalizedButtons),
    });
  }, []);

  useEffect(() => {
    const originalAlert = Alert.alert;
    (Alert as any).alert = (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) => {
      showAlert(title, message, buttons, options);
    };

    return () => {
      (Alert as any).alert = originalAlert;
    };
  }, [showAlert]);

  const value = useMemo(() => ({ showAlert }), [showAlert]);

  function closeWith(button?: AlertButton) {
    if (!state || closingRef.current) return;
    closingRef.current = true;
    pendingAction.current = button?.onPress || null;
    pendingDismiss.current = null;
    setState(null);
    schedulePendingCallbacksFallback();
  }

  function dismissFromSystem() {
    if (!state || closingRef.current) return;
    const dismissMode = getDismissMode(state.optionsProvided, state.options.cancelable);
    if (Platform.OS === 'android' && dismissMode === 'blocked') return;

    const cancelButton = state.buttons.find((button) => button.style === 'cancel');
    closingRef.current = true;
    if (Platform.OS === 'android' && dismissMode === 'explicit') {
      pendingDismiss.current = state.options.onDismiss || null;
      pendingAction.current = null;
    } else {
      // No fourth Alert options argument: preserve the app's established custom
      // AppAlert behavior, where Android Back follows the visible cancel action.
      pendingDismiss.current = null;
      pendingAction.current = cancelButton?.onPress || null;
    }
    setState(null);
    schedulePendingCallbacksFallback();
  }

  function dismissFromBackdrop() {
    if (!state || getDismissMode(state.optionsProvided, state.options.cancelable) !== 'explicit') return;
    dismissFromSystem();
  }

  function schedulePendingCallbacksFallback() {
    // React Native's Modal.onDismiss is an iOS contract and fires after the
    // dismissal animation completes. Android does not expose that callback,
    // so only Android uses a short fallback before invoking Alert callbacks.
    if (Platform.OS === 'ios') return;
    setTimeout(runPendingCallbacks, 160);
  }

  function runPendingCallbacks() {
    const dismiss = pendingDismiss.current;
    const action = pendingAction.current;
    pendingDismiss.current = null;
    pendingAction.current = null;
    closingRef.current = false;
    dismiss?.();
    action?.();
  }

  const tone = adaptPremiumAlertTone(TONES[state?.tone || 'info'], palette, resolved);
  const buttons = state?.buttons || [];
  const primaryIndex = getPrimaryButtonIndex(buttons);
  const stackActions = buttons.length > 2;
  const splitActions = buttons.length === 2;
  const canDismissBackdrop = Platform.OS === 'android' && !!state && getDismissMode(state.optionsProvided, state.options.cancelable) === 'explicit';

  return (
    <AlertContext.Provider value={value}>
      {children}
      <Modal
        transparent
        animationType="fade"
        visible={!!state}
        statusBarTranslucent={Platform.OS === 'android'}
        hardwareAccelerated={Platform.OS === 'android'}
        onDismiss={runPendingCallbacks}
        onRequestClose={dismissFromSystem}
      >
        <SafeAreaView style={s.overlay} edges={['top', 'bottom']}>
          {canDismissBackdrop ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={dismissFromBackdrop}
              accessible={false}
            />
          ) : null}

          <View
            style={s.card}
            accessibilityViewIsModal
            importantForAccessibility="yes"
          >
            <View style={s.accentRail}>
              <View style={[s.accentRailFill, { backgroundColor: tone.foreground }]} />
            </View>

            <ScrollView
              style={s.bodyScroll}
              contentContainerStyle={s.bodyContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <View style={s.headerRow}>
                <View style={[s.visualStage, { backgroundColor: tone.background, borderColor: tone.border }]}>
                  <View style={[s.visualOrbLarge, { borderColor: tone.border }]} />
                  <View style={[s.visualOrbSmall, { backgroundColor: tone.foreground }]} />
                  <View style={[s.iconWrap, { borderColor: tone.border }]}>
                    <Ionicons name={tone.icon as any} size={29} color={tone.foreground} />
                  </View>
                  <View style={[s.signalChip, { borderColor: tone.border }]}>
                    <View style={[s.signalDot, { backgroundColor: tone.foreground }]} />
                    <View style={s.signalLine} />
                  </View>
                </View>

                <View style={s.headingCopy}>
                  <Text style={[s.kicker, { color: tone.foreground }]}>{tone.label}</Text>
                  <Text style={s.title}>{state?.title}</Text>
                </View>
              </View>

              {!!state?.message && <Text style={s.message}>{state.message}</Text>}
            </ScrollView>

            <View style={[s.actions, stackActions && s.actionsStacked]}>
              {buttons.map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                const primary = !cancel && !destructive && index === primaryIndex;
                return (
                  <TouchableOpacity
                    key={`${button.text || 'OK'}_${index}`}
                    style={[
                      s.button,
                      splitActions && s.buttonFlexible,
                      stackActions && s.buttonStacked,
                      primary && s.primaryButton,
                      primary && tone.name === 'success' && s.successPrimaryButton,
                      destructive && s.destructiveButton,
                      cancel && s.cancelButton,
                    ]}
                    onPress={() => closeWith(button)}
                    activeOpacity={0.86}
                    accessibilityRole="button"
                    accessibilityLabel={button.text || 'OK'}
                  >
                    <Text
                      style={[
                        s.buttonText,
                        primary && s.primaryText,
                        destructive && s.destructiveText,
                        cancel && s.cancelText,
                      ]}
                    >
                      {button.text || 'OK'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </SafeAreaView>
      </Modal>
    </AlertContext.Provider>
  );
}

function getDismissMode(optionsProvided: boolean, cancelable?: boolean): 'legacy' | 'blocked' | 'explicit' {
  if (!optionsProvided) return 'legacy';
  return cancelable === true ? 'explicit' : 'blocked';
}

function normalizeButtons(buttons?: AlertButton[]) {
  if (!buttons || !buttons.length) return [{ text: 'OK', style: 'default' as const }];
  return buttons.map((button) => ({
    text: button.text || 'OK',
    onPress: button.onPress,
    style: button.style || 'default',
  }));
}

function getPrimaryButtonIndex(buttons: AlertButton[]) {
  for (let index = buttons.length - 1; index >= 0; index -= 1) {
    if (buttons[index].style !== 'cancel' && buttons[index].style !== 'destructive') return index;
  }
  return -1;
}

function inferTone(title: string, message: string, buttons: AlertButton[]): AlertToneName {
  if (buttons.some((button) => button.style === 'destructive')) return 'danger';

  const normalizedTitle = title.trim().toLowerCase();
  const normalizedMessage = message.trim().toLowerCase();
  const content = `${normalizedTitle} ${normalizedMessage}`.trim();

  if (/\b(error|failed|failure|could not|unable|permission denied|sign in required|session expired)\b/.test(content)) {
    return 'danger';
  }

  if (buttons.length > 1) {
    if (/\b(export ready|ready to share|ready to download)\b/.test(content)) return 'success';
    return 'decision';
  }

  // Validation, access and blocked-state language must win over incidental
  // completion words in the body (for example, "cannot be submitted").
  if (
    /\b(not allowed|missing|required|invalid|warning|unavailable|not available|no longer available|closed|limited|limit|not found|nothing|no results|no changes?|already|read-only|inactive|not started|mismatch|weak password|permission needed|cannot|can't|blocked|expired|duplicate|multiple matches|no working|empty file)\b/.test(content)
    || /\b(needed|needs)\b/.test(normalizedTitle)
    || /^complete\b/.test(normalizedTitle)
    || /^select\b/.test(normalizedTitle)
    || /^choose\b/.test(normalizedTitle)
    || /^enter\b/.test(normalizedTitle)
    || /^fix\b/.test(normalizedTitle)
    || /^add\b/.test(normalizedTitle)
    || /^review\b/.test(normalizedTitle)
    || /^check\b/.test(normalizedTitle)
    || /\bwith failures\b/.test(normalizedTitle)
    || normalizedTitle === 'supervisor swap only'
    || normalizedTitle === 'no employee found'
  ) {
    return 'warning';
  }

  // Completion color is intentionally title-led. Message bodies often mention
  // words such as "saved", "submitted" or "review" while describing a
  // neutral/blocked state, so they must not paint the alert green by accident.
  if (
    /\b(success|successful|saved|submitted|sent|approved|confirmed|updated|imported|published|ready|done|complete|completed|resent|connected|loaded|restored|refreshed|exported|uploaded|processed|created|deleted|removed|replaced|reset|applied|cancelled|canceled|withdrawn|retired|requested|added|checked)\b/.test(normalizedTitle)
    && !/^complete\b/.test(normalizedTitle)
    && !/\b(later|limited|changed|changes requested|requested changes)\b/.test(normalizedTitle)
  ) {
    return 'success';
  }

  if (/\b(rejected|review needed|review required|needs review|check details)\b/.test(content)) return 'warning';
  return 'info';
}

const baseStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 27, 53, 0.64)',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  card: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '100%',
    alignSelf: 'center',
    backgroundColor: '#FFFDFC',
    borderRadius: 30,
    borderWidth: 1,
    borderColor: 'rgba(16,33,61,0.10)',
    padding: 18,
    overflow: 'hidden',
    ...shadow.soft,
  },
  accentRail: {
    position: 'absolute',
    top: 0,
    left: 30,
    right: 30,
    height: 3,
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(16,33,61,0.04)',
  },
  accentRailFill: { flex: 1, opacity: 0.9 },
  bodyScroll: { flexShrink: 1 },
  bodyContent: { flexGrow: 0, paddingTop: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  visualStage: {
    width: 78,
    height: 78,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  visualOrbLarge: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 999,
    borderWidth: 1,
    right: -32,
    top: -28,
    opacity: 0.95,
  },
  visualOrbSmall: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 999,
    left: 11,
    top: 12,
    opacity: 0.82,
  },
  iconWrap: {
    width: 50,
    height: 50,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.86)',
    borderWidth: 1,
  },
  signalChip: {
    position: 'absolute',
    right: 7,
    bottom: 7,
    width: 26,
    height: 16,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  signalDot: { width: 5, height: 5, borderRadius: 999 },
  signalLine: { width: 8, height: 2, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.18)' },
  headingCopy: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.9, marginBottom: 4 },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
    letterSpacing: -0.35,
  },
  message: {
    color: '#5F6B7C',
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
    marginTop: 16,
    paddingHorizontal: 2,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 20,
  },
  actionsStacked: { flexDirection: 'column' },
  button: {
    minHeight: 48,
    minWidth: 112,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: 'rgba(16,33,61,0.10)',
  },
  buttonFlexible: { flex: 1 },
  buttonStacked: { width: '100%' },
  primaryButton: { backgroundColor: colors.navy, borderColor: colors.navy },
  successPrimaryButton: { backgroundColor: '#2B7655', borderColor: '#2B7655' },
  destructiveButton: { backgroundColor: '#C84A42', borderColor: '#C84A42' },
  cancelButton: { backgroundColor: Platform.OS === 'android' ? '#FFFDFC' : colors.cream2 },
  buttonText: { color: colors.text, fontSize: 14.5, fontWeight: '900', lineHeight: 19 },
  primaryText: { color: '#FFFFFF' },
  destructiveText: { color: '#FFFFFF' },
  cancelText: { color: '#5F6B7C' },
});
