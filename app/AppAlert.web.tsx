import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from './icons/DutySyncIonicons';

import { portalTheme, usePortalStyles, type PortalTheme } from './portal/ui/portalTheme';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { adaptPremiumAlertTone } from './appearance/premiumAlertAppearance';

type AlertButton = { text?: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' };
type AlertToneName = 'success' | 'danger' | 'warning' | 'info' | 'decision';
type AlertOptions = {
  cancelable?: boolean;
  onDismiss?: () => void;
  tone?: AlertToneName;
};
type AlertState = { title: string; message: string; buttons: AlertButton[]; options: AlertOptions; optionsProvided: boolean; tone: AlertToneName };
type AlertContextValue = { showAlert: (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) => void };
type Tone = { name: AlertToneName; label: string; icon: string; background: string; foreground: string; border: string };

const AlertContext = createContext<AlertContextValue | null>(null);

const TONES: Record<AlertToneName, Tone> = {
  success: { name: 'success', label: 'SUCCESS', icon: 'checkmark-circle-outline', background: '#E8F6EE', foreground: '#287A58', border: '#CBE8D8' },
  danger: { name: 'danger', label: 'ATTENTION', icon: 'warning-outline', background: '#FDEAE8', foreground: '#B83A34', border: '#F2C5C1' },
  warning: { name: 'warning', label: 'CHECK DETAILS', icon: 'alert-circle-outline', background: '#FFF3DF', foreground: '#9B5500', border: '#F3D7AA' },
  info: { name: 'info', label: 'DUTYSYNC NOTICE', icon: 'information-circle-outline', background: '#E7F6FD', foreground: '#236887', border: '#C8E8F5' },
  decision: { name: 'decision', label: 'CONFIRM ACTION', icon: 'options-outline', background: '#EEEAFE', foreground: '#6651C7', border: '#DCD5F7' },
};

export function useAppAlert() {
  return useContext(AlertContext) || {
    showAlert: (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) =>
      Alert.alert(title, message, buttons as any, options as any),
  };
}

export function AppAlertProvider({ children }: { children: React.ReactNode }) {
  const {palette,resolved}=usePremiumAppearance();
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const [state, setState] = useState<AlertState | null>(null);
  const triggerRef = useRef<any>(null);
  const dialogRef = useRef<any>(null);

  const showAlert = useCallback((title: string, message = '', buttons?: AlertButton[], options?: AlertOptions) => {
    triggerRef.current = globalThis.document?.activeElement || null;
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

  useEffect(() => {
    const originalAlert = Alert.alert;
    (Alert as any).alert = showAlert;
    return () => { (Alert as any).alert = originalAlert; };
  }, [showAlert]);

  useEffect(() => {
    if (!state) return;
    const frame = globalThis.requestAnimationFrame?.(() => {
      dialogRef.current?.querySelector?.('button,[tabindex="0"]')?.focus?.();
    });
    return () => { if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame); };
  }, [state]);

  const value = useMemo(() => ({ showAlert }), [showAlert]);

  function closeWith(button?: AlertButton) {
    setState(null);
    queueMicrotask(() => {
      triggerRef.current?.focus?.();
      button?.onPress?.();
    });
  }

  function dismissFromSystem() {
    if (!state) return;
    const dismissMode = getDismissMode(state.optionsProvided, state.options.cancelable);
    if (dismissMode === 'blocked') return;
    if (dismissMode === 'legacy') {
      closeWith(state.buttons.find((button) => button.style === 'cancel'));
      return;
    }

    const onDismiss = state.options.onDismiss;
    setState(null);
    queueMicrotask(() => {
      triggerRef.current?.focus?.();
      onDismiss?.();
    });
  }

  function handleKeyDown(event: any) {
    if (event.key === 'Escape') {
      if (!state) return;
      const dismissMode = getDismissMode(state.optionsProvided, state.options.cancelable);
      if (dismissMode === 'blocked') return;
      if (dismissMode === 'explicit') {
        event.preventDefault();
        dismissFromSystem();
        return;
      }
      const cancel = state.buttons.find((button) => button.style === 'cancel');
      if (cancel) {
        event.preventDefault();
        closeWith(cancel);
      }
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll?.('button,[tabindex="0"]') || []) as any[];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && globalThis.document?.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && globalThis.document?.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const tone = adaptPremiumAlertTone(TONES[state?.tone || 'info'],palette,resolved);
  const buttons = state?.buttons || [];
  const primaryIndex = getPrimaryButtonIndex(buttons);
  const stackActions = buttons.length > 2;
  const splitActions = buttons.length === 2;

  return (
    <AlertContext.Provider value={value}>
      {children}
      <Modal transparent animationType="fade" visible={!!state} onRequestClose={dismissFromSystem}>
        <View style={styles.overlay}>
          {state && getDismissMode(state.optionsProvided, state.options.cancelable) === 'explicit' ? <Pressable style={StyleSheet.absoluteFill} onPress={dismissFromSystem} accessible={false} /> : null}
          <View
            ref={dialogRef}
            {...({ role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'dutysync-alert-title', 'aria-describedby': state?.message ? 'dutysync-alert-message' : undefined, onKeyDown: handleKeyDown } as any)}
            style={styles.card}
          >
            <View style={styles.accentRail}><View style={[styles.accentRailFill, { backgroundColor: tone.foreground }]} /></View>

            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false}>
              <View style={styles.headerRow}>
                <View style={[styles.visualStage, { backgroundColor: tone.background, borderColor: tone.border }]}>
                  <View style={[styles.visualOrbLarge, { borderColor: tone.border }]} />
                  <View style={[styles.visualOrbSmall, { backgroundColor: tone.foreground }]} />
                  <View style={[styles.iconWrap, { borderColor: tone.border }]}>
                    <Ionicons name={tone.icon as any} size={28} color={tone.foreground} />
                  </View>
                  <View style={[styles.signalChip, { borderColor: tone.border }]}>
                    <View style={[styles.signalDot, { backgroundColor: tone.foreground }]} />
                    <View style={styles.signalLine} />
                  </View>
                </View>
                <View style={styles.headingCopy}>
                  <Text style={[styles.kicker, { color: tone.foreground }]}>{tone.label}</Text>
                  <Text nativeID="dutysync-alert-title" style={styles.title}>{state?.title}</Text>
                </View>
              </View>

              {state?.message ? <Text nativeID="dutysync-alert-message" style={styles.message}>{state.message}</Text> : null}
            </ScrollView>

            <View style={[styles.actions, stackActions && styles.actionsStacked]}>
              {buttons.map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                const primary = !cancel && !destructive && index === primaryIndex;
                return (
                  <Pressable
                    key={`${button.text || 'OK'}_${index}`}
                    accessibilityRole="button"
                    onPress={() => closeWith(button)}
                    style={({ hovered, focused, pressed }: any) => [
                      styles.button,
                      splitActions && styles.buttonFlexible,
                      stackActions && styles.buttonStacked,
                      primary && styles.primaryButton,
                      primary && tone.name === 'success' && styles.successPrimaryButton,
                      destructive && styles.destructiveButton,
                      cancel && styles.cancelButton,
                      hovered && styles.buttonHover,
                      focused && styles.focused,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.buttonText, (primary || destructive) && styles.buttonTextOnColor, cancel && styles.cancelText]}>{button.text || 'OK'}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </AlertContext.Provider>
  );
}

function getDismissMode(optionsProvided: boolean, cancelable?: boolean): 'legacy' | 'blocked' | 'explicit' {
  if (!optionsProvided) return 'legacy';
  return cancelable === true ? 'explicit' : 'blocked';
}

function normalizeButtons(buttons?: AlertButton[]) {
  if (!buttons?.length) return [{ text: 'OK', style: 'default' as const }];
  return buttons.map((button) => ({ text: button.text || 'OK', onPress: button.onPress, style: button.style || 'default' }));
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

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,27,53,0.56)', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '100%',
    backgroundColor: portalTheme.colors.dialogSurface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: portalTheme.colors.dialogBorder,
    padding: 20,
    overflow: 'hidden',
    shadowColor: '#061B35',
    shadowOpacity: 0.18,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 16 },
  },
  accentRail: { position: 'absolute', top: 0, left: 34, right: 34, height: 3, borderBottomLeftRadius: 999, borderBottomRightRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(16,33,61,0.04)' },
  accentRailFill: { flex: 1, opacity: 0.9 },
  bodyScroll: { flexShrink: 1 },
  bodyContent: { flexGrow: 0, paddingTop: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  visualStage: { width: 76, height: 76, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
  visualOrbLarge: { position: 'absolute', width: 70, height: 70, borderRadius: 999, borderWidth: 1, right: -31, top: -27 },
  visualOrbSmall: { position: 'absolute', width: 8, height: 8, borderRadius: 999, left: 11, top: 11, opacity: 0.82 },
  iconWrap: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.dialogIconSurface, borderWidth: 1 },
  signalChip: { position: 'absolute', right: 7, bottom: 7, width: 26, height: 16, borderRadius: 999, borderWidth: 1, backgroundColor: portalTheme.colors.dialogSignalSurface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  signalDot: { width: 5, height: 5, borderRadius: 999 },
  signalLine: { width: 8, height: 2, borderRadius: 999, backgroundColor: portalTheme.colors.dialogSignalLine },
  headingCopy: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 11, lineHeight: 15, fontWeight: '900', letterSpacing: 0.9, marginBottom: 4 },
  title: { color: portalTheme.colors.textStrong, fontSize: 22, lineHeight: 28, fontWeight: '900', letterSpacing: -0.35 },
  message: { color: portalTheme.colors.dialogText, fontSize: 15, lineHeight: 22, fontWeight: '600', marginTop: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  actionsStacked: { flexDirection: 'column' },
  button: { minHeight: 48, minWidth: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 15, borderWidth: 1, borderColor: portalTheme.colors.borderStrong, backgroundColor: portalTheme.colors.surface, paddingHorizontal: 16 },
  buttonFlexible: { flex: 1 },
  buttonStacked: { width: '100%' },
  primaryButton: { backgroundColor: portalTheme.colors.navy, borderColor: portalTheme.colors.navy },
  successPrimaryButton: { backgroundColor: portalTheme.colors.successAction, borderColor: portalTheme.colors.successAction },
  destructiveButton: { backgroundColor: portalTheme.colors.dangerAction, borderColor: portalTheme.colors.dangerAction },
  cancelButton: { backgroundColor: portalTheme.colors.cream, borderColor: portalTheme.colors.border },
  buttonHover: { transform: [{ translateY: -1 }], borderColor: portalTheme.colors.coral },
  buttonText: { color: portalTheme.colors.text, fontSize: 14, lineHeight: 19, fontWeight: '900' },
  buttonTextOnColor: { color: '#FFFFFF' },
  cancelText: { color: portalTheme.colors.mutedStrong },
  focused: { outlineStyle: 'solid', outlineWidth: 3, outlineColor: portalTheme.colors.focus, outlineOffset: 2 } as any,
  pressed: { opacity: 0.86, transform: [{ translateY: 0 }] },
});
const styles = createPortalStyles(portalTheme);
