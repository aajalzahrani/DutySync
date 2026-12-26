import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import SemanticTextInput from '../../components/SemanticTextInput';
import type { SemanticTextInputProps } from '../../components/SemanticTextInput.types';
import { portalTheme, usePortalStyles, type PortalTheme } from './portalTheme';

type Tone = 'primary' | 'secondary' | 'danger' | 'quiet';

export function PortalButton({ label, icon, tone = 'secondary', disabled, busy, onPress }: {
  label: string;
  icon?: string;
  tone?: Tone;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const inactive = disabled || busy;
  const onColor = tone === 'primary' || tone === 'danger';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ hovered, focused, pressed }: any) => [
        styles.button,
        styles[`button_${tone}`],
        hovered && !inactive && styles[`buttonHovered_${tone}`],
        focused && styles.focused,
        pressed && !inactive && styles.pressed,
        inactive && styles.disabled,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={onColor ? '#FFFFFF' : portalTheme.colors.text} /> : null}
      {!busy && icon ? <Ionicons name={icon as any} size={16} color={onColor ? '#FFFFFF' : portalTheme.colors.text} /> : null}
      <Text style={[styles.buttonLabel, onColor && styles.buttonLabelOnColor]}>{label}</Text>
    </Pressable>
  );
}

export function PortalIconButton({ label, icon, selected, onPress }: { label: string; icon: string; selected?: boolean; onPress?: () => void }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ hovered, focused, pressed }: any) => [
        styles.iconButton,
        selected && styles.iconButtonSelected,
        hovered && styles.iconButtonHovered,
        focused && styles.focused,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon as any} size={18} color={selected ? portalTheme.colors.coral : portalTheme.colors.text} />
    </Pressable>
  );
}

export function PortalCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PortalPage({ children }: { children: React.ReactNode }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={styles.page}>{children}</View>;
}

export function PortalToolbar({ children }: { children: React.ReactNode }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={styles.toolbar}>{children}</View>;
}

export function PortalField({ label, error, ...props }: SemanticTextInputProps & { label: string; error?: string }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <SemanticTextInput
        {...props}
        accessibilityLabel={props.accessibilityLabel || label}
        aria-invalid={!!error}
        selectionColor={portalTheme.colors.coral}
        style={[styles.field, props.multiline && styles.fieldMultiline, props.style]}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function PortalStatusBadge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <View style={[styles.badge, styles[`badge_${tone}`]]}>
      <Text style={[styles.badgeText, styles[`badgeText_${tone}`]]}>{label}</Text>
    </View>
  );
}

export function PortalEmptyState({ title, message, icon = 'file-tray-outline', action }: { title: string; message: string; icon?: string; action?: React.ReactNode }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <View style={styles.emptyState} accessibilityLiveRegion="polite">
      <View style={styles.emptyIcon}><Ionicons name={icon as any} size={23} color={portalTheme.colors.iconPrimary} /></View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {action}
    </View>
  );
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  button: {
    minHeight: portalTheme.density.controlHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: portalTheme.radius.md,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  button_primary: { backgroundColor: portalTheme.colors.navy, borderColor: portalTheme.colors.navy, ...portalTheme.shadows.soft },
  button_secondary: { backgroundColor: portalTheme.colors.surface, borderColor: portalTheme.colors.borderStrong },
  button_danger: { backgroundColor: portalTheme.colors.dangerAction, borderColor: portalTheme.colors.dangerAction, ...portalTheme.shadows.soft },
  button_quiet: { backgroundColor: 'transparent', borderColor: 'transparent' },
  buttonHovered_primary: { backgroundColor: portalTheme.colors.navyRaised, borderColor: portalTheme.colors.navyRaised },
  buttonHovered_secondary: { backgroundColor: portalTheme.colors.surfaceMuted, borderColor: portalTheme.colors.coral },
  buttonHovered_danger: { backgroundColor: '#B73531', borderColor: '#B73531' },
  buttonHovered_quiet: { backgroundColor: portalTheme.colors.surfaceMuted },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.84 },
  disabled: { opacity: 0.46 },
  buttonLabel: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '800' },
  buttonLabelOnColor: { color: '#FFFFFF' },
  iconButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: portalTheme.radius.md,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    backgroundColor: portalTheme.colors.surface,
  },
  iconButtonSelected: { backgroundColor: portalTheme.colors.coralSoft, borderColor: portalTheme.colors.coral },
  iconButtonHovered: { backgroundColor: portalTheme.colors.surfaceMuted, borderColor: portalTheme.colors.borderStrong },
  card: {
    backgroundColor: portalTheme.colors.surfaceRaised,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    borderRadius: portalTheme.radius.lg,
    padding: portalTheme.density.comfortableCardPadding,
    ...portalTheme.shadows.card,
  },
  page: { width: '100%', gap: portalTheme.density.sectionGap },
  toolbar: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: portalTheme.spacing.sm,
  },
  fieldGroup: { gap: 6 },
  fieldLabel: { ...portalTheme.typography.label, color: portalTheme.colors.text },
  field: {
    minHeight: portalTheme.density.controlHeight,
    borderWidth: 1,
    borderColor: portalTheme.colors.borderStrong,
    borderRadius: portalTheme.radius.md,
    backgroundColor: portalTheme.colors.surface,
    color: portalTheme.colors.text,
    fontSize: 14,
    paddingHorizontal: 12,
    outlineStyle: 'none',
  } as any,
  fieldMultiline: { minHeight: 92, paddingTop: 10, textAlignVertical: 'top' },
  fieldError: { ...portalTheme.typography.caption, color: portalTheme.colors.danger },
  badge: {
    alignSelf: 'flex-start',
    minHeight: 24,
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 9,
    backgroundColor: portalTheme.colors.surfaceMuted,
  },
  badge_neutral: { backgroundColor: portalTheme.colors.surfaceMuted, borderColor: portalTheme.colors.border },
  badge_success: { backgroundColor: portalTheme.colors.successSoft, borderColor: '#C5E8D5' },
  badge_warning: { backgroundColor: portalTheme.colors.warningSoft, borderColor: '#F1D9AC' },
  badge_danger: { backgroundColor: portalTheme.colors.dangerSoft, borderColor: '#F0C7C4' },
  badgeText: { fontSize: 11, fontWeight: '900', color: portalTheme.colors.muted },
  badgeText_neutral: { color: portalTheme.colors.mutedStrong },
  badgeText_success: { color: portalTheme.colors.success },
  badgeText_warning: { color: portalTheme.colors.warning },
  badgeText_danger: { color: portalTheme.colors.danger },
  emptyState: {
    minHeight: 184,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 22,
    borderRadius: portalTheme.radius.lg,
    backgroundColor: portalTheme.colors.surfaceTint,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
  },
  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: portalTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: portalTheme.colors.coralSoft,
  },
  emptyTitle: { ...portalTheme.typography.sectionTitle, color: portalTheme.colors.text, textAlign: 'center' },
  emptyMessage: { ...portalTheme.typography.body, color: portalTheme.colors.muted, textAlign: 'center', maxWidth: 460 },
});
const styles = createPortalStyles(portalTheme);
