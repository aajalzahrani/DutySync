import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, shadow } from './theme';

type AlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

type AlertState = {
  title: string;
  message: string;
  buttons: AlertButton[];
};

type AlertContextValue = {
  showAlert: (title: string, message?: string, buttons?: AlertButton[]) => void;
};

const AlertContext = createContext<AlertContextValue | null>(null);

export function useAppAlert() {
  const value = useContext(AlertContext);
  if (!value) {
    return {
      showAlert: (title: string, message?: string, buttons?: AlertButton[]) =>
        Alert.alert(title, message, buttons as any),
    };
  }
  return value;
}

export function AppAlertProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AlertState | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);

  const showAlert = (title: string, message = '', buttons?: AlertButton[]) => {
    const normalized = normalizeButtons(buttons);
    setState({
      title: String(title || 'DutySync'),
      message: String(message || ''),
      buttons: normalized,
    });
  };

  useEffect(() => {
    const originalAlert = Alert.alert;
    (Alert as any).alert = (title: string, message?: string, buttons?: AlertButton[]) => {
      showAlert(title, message, buttons);
    };

    return () => {
      (Alert as any).alert = originalAlert;
    };
  }, []);

  const value = useMemo(() => ({ showAlert }), []);

  function closeWith(button?: AlertButton) {
    pendingAction.current = button?.onPress || null;
    setState(null);
    setTimeout(runPendingAction, 80);
  }

  function runPendingAction() {
    const action = pendingAction.current;
    pendingAction.current = null;
    if (action) action();
  }

  const tone = getTone(state?.buttons || []);

  return (
    <AlertContext.Provider value={value}>
      {children}
      <Modal
        transparent
        animationType="fade"
        visible={!!state}
        onDismiss={runPendingAction}
        onRequestClose={() => closeWith(state?.buttons.find((b) => b.style === 'cancel'))}
      >
        <View style={s.overlay}>
          <View style={s.card}>
            <View style={[s.iconWrap, { backgroundColor: tone.bg }]}>
              <Ionicons name={tone.icon as any} size={26} color={tone.fg} />
            </View>
            <Text style={s.title}>{state?.title}</Text>
            {!!state?.message && <Text style={s.message}>{state.message}</Text>}

            <View style={s.actions}>
              {(state?.buttons || []).map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                const primary = !cancel && !destructive && index === (state?.buttons.length || 1) - 1;
                return (
                  <TouchableOpacity
                    key={`${button.text || 'OK'}_${index}`}
                    style={[
                      s.button,
                      primary && s.primaryButton,
                      destructive && s.destructiveButton,
                      cancel && s.cancelButton,
                    ]}
                    onPress={() => closeWith(button)}
                    activeOpacity={0.86}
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
        </View>
      </Modal>
    </AlertContext.Provider>
  );
}

function normalizeButtons(buttons?: AlertButton[]) {
  if (!buttons || !buttons.length) return [{ text: 'OK', style: 'default' as const }];
  return buttons.map((button) => ({
    text: button.text || 'OK',
    onPress: button.onPress,
    style: button.style || 'default',
  }));
}

function getTone(buttons: AlertButton[]) {
  if (buttons.some((button) => button.style === 'destructive')) {
    return { bg: colors.redSoft, fg: colors.red, icon: 'warning-outline' };
  }
  if (buttons.some((button) => String(button.text || '').toLowerCase().includes('approve') || String(button.text || '').toLowerCase().includes('accept'))) {
    return { bg: colors.sageSoft, fg: colors.sage, icon: 'checkmark-circle-outline' };
  }
  return { bg: colors.coralSoft, fg: colors.coral, icon: 'information-circle-outline' };
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 27, 53, 0.58)',
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 20,
    ...shadow.soft,
  },
  iconWrap: {
    width: 54,
    height: 54,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
  },
  message: {
    color: colors.mutedText,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
    marginTop: 8,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 20,
  },
  button: {
    minHeight: 46,
    minWidth: 96,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  primaryButton: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  destructiveButton: {
    backgroundColor: colors.red,
    borderColor: colors.red,
  },
  cancelButton: {
    backgroundColor: Platform.OS === 'android' ? '#FFFFFF' : colors.cream2,
  },
  buttonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '900',
  },
  primaryText: {
    color: '#FFFFFF',
  },
  destructiveText: {
    color: '#FFFFFF',
  },
  cancelText: {
    color: colors.mutedText,
  },
});
