import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { portalTheme } from './portal/ui/portalTheme';

type AlertButton = { text?: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' };
type AlertState = { title: string; message: string; buttons: AlertButton[] };
type AlertContextValue = { showAlert: (title: string, message?: string, buttons?: AlertButton[]) => void };

const AlertContext = createContext<AlertContextValue | null>(null);

export function useAppAlert() {
  return useContext(AlertContext) || { showAlert: (title: string, message?: string, buttons?: AlertButton[]) => Alert.alert(title, message, buttons as any) };
}

export function AppAlertProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AlertState | null>(null);
  const triggerRef = useRef<any>(null);
  const dialogRef = useRef<any>(null);

  const showAlert = useCallback((title: string, message = '', buttons?: AlertButton[]) => {
    triggerRef.current = globalThis.document?.activeElement || null;
    setState({ title: String(title || 'DutySync'), message: String(message || ''), buttons: normalizeButtons(buttons) });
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

  function handleKeyDown(event: any) {
    if (event.key === 'Escape') {
      const cancel = state?.buttons.find((button) => button.style === 'cancel');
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

  const tone = getTone(state?.buttons || []);

  return (
    <AlertContext.Provider value={value}>
      {children}
      <Modal transparent animationType="fade" visible={!!state} onRequestClose={() => closeWith(state?.buttons.find((button) => button.style === 'cancel'))}>
        <View style={styles.overlay}>
          <View
            ref={dialogRef}
            {...({ role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'dutysync-alert-title', 'aria-describedby': state?.message ? 'dutysync-alert-message' : undefined, onKeyDown: handleKeyDown } as any)}
            style={styles.card}
          >
            <View style={[styles.iconWrap, { backgroundColor: tone.background }]}><Ionicons name={tone.icon as any} size={24} color={tone.foreground} /></View>
            <Text nativeID="dutysync-alert-title" style={styles.title}>{state?.title}</Text>
            {state?.message ? <Text nativeID="dutysync-alert-message" style={styles.message}>{state.message}</Text> : null}
            <View style={styles.actions}>
              {(state?.buttons || []).map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                const primary = !cancel && !destructive && index === (state?.buttons.length || 1) - 1;
                return (
                  <Pressable
                    key={`${button.text || 'OK'}_${index}`}
                    accessibilityRole="button"
                    onPress={() => closeWith(button)}
                    style={({ hovered, focused, pressed }: any) => [styles.button, primary && styles.primaryButton, destructive && styles.destructiveButton, hovered && styles.buttonHover, focused && styles.focused, pressed && styles.pressed]}
                  >
                    <Text style={[styles.buttonText, (primary || destructive) && styles.buttonTextOnColor]}>{button.text || 'OK'}</Text>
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

function normalizeButtons(buttons?: AlertButton[]) {
  if (!buttons?.length) return [{ text: 'OK', style: 'default' as const }];
  return buttons.map((button) => ({ text: button.text || 'OK', onPress: button.onPress, style: button.style || 'default' }));
}

function getTone(buttons: AlertButton[]) {
  if (buttons.some((button) => button.style === 'destructive')) return { background: portalTheme.colors.dangerSoft, foreground: portalTheme.colors.danger, icon: 'warning-outline' };
  if (buttons.some((button) => /approve|accept/i.test(String(button.text || '')))) return { background: portalTheme.colors.successSoft, foreground: portalTheme.colors.success, icon: 'checkmark-circle-outline' };
  return { background: portalTheme.colors.coralSoft, foreground: portalTheme.colors.coral, icon: 'information-circle-outline' };
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,27,53,0.48)', padding: 20 },
  card: { width: '100%', maxWidth: 520, backgroundColor: portalTheme.colors.surface, borderRadius: portalTheme.radius.lg, borderWidth: 1, borderColor: portalTheme.colors.border, padding: 22, shadowColor: '#061B35', shadowOpacity: 0.2, shadowRadius: 28, shadowOffset: { width: 0, height: 14 } },
  iconWrap: { width: 46, height: 46, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { color: portalTheme.colors.text, fontSize: 20, lineHeight: 26, fontWeight: '900' },
  message: { color: portalTheme.colors.muted, fontSize: 14, lineHeight: 21, fontWeight: '500', marginTop: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 9, marginTop: 22 },
  button: { minHeight: 42, minWidth: 92, alignItems: 'center', justifyContent: 'center', borderRadius: portalTheme.radius.md, borderWidth: 1, borderColor: portalTheme.colors.borderStrong, backgroundColor: portalTheme.colors.surface, paddingHorizontal: 15 },
  primaryButton: { backgroundColor: portalTheme.colors.navy, borderColor: portalTheme.colors.navy },
  destructiveButton: { backgroundColor: portalTheme.colors.danger, borderColor: portalTheme.colors.danger },
  buttonHover: { borderColor: portalTheme.colors.coral },
  buttonText: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '900' },
  buttonTextOnColor: { color: '#FFFFFF' },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.82 },
});
