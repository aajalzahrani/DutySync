import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { portalTheme } from './portalTheme';

type Tone = 'primary' | 'secondary' | 'danger' | 'quiet';

export function PortalButton({ label, icon, tone = 'secondary', disabled, busy, onPress }: {
  label: string;
  icon?: string;
  tone?: Tone;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const inactive = disabled || busy;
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
        hovered && !inactive && styles.buttonHovered,
        focused && styles.focused,
        pressed && !inactive && styles.pressed,
        inactive && styles.disabled,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={tone === 'primary' || tone === 'danger' ? '#FFFFFF' : portalTheme.colors.text} /> : null}
      {!busy && icon ? <Ionicons name={icon as any} size={17} color={tone === 'primary' || tone === 'danger' ? '#FFFFFF' : portalTheme.colors.text} /> : null}
      <Text style={[styles.buttonLabel, (tone === 'primary' || tone === 'danger') && styles.buttonLabelOnColor]}>{label}</Text>
    </Pressable>
  );
}

export function PortalIconButton({ label, icon, selected, onPress }: { label: string; icon: string; selected?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ hovered, focused, pressed }: any) => [styles.iconButton, selected && styles.iconButtonSelected, hovered && styles.buttonHovered, focused && styles.focused, pressed && styles.pressed]}
    >
      <Ionicons name={icon as any} size={19} color={selected ? portalTheme.colors.coral : portalTheme.colors.text} />
    </Pressable>
  );
}

export function PortalCard({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PortalPage({ children }: { children: React.ReactNode }) {
  return <View style={styles.page}>{children}</View>;
}

export function PortalToolbar({ children }: { children: React.ReactNode }) {
  return <View style={styles.toolbar}>{children}</View>;
}

export function PortalField({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={props.accessibilityLabel || label}
        aria-invalid={!!error}
        style={[styles.field, props.multiline && styles.fieldMultiline, props.style]}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function PortalStatusBadge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' }) {
  return <View style={[styles.badge, styles[`badge_${tone}`]]}><Text style={[styles.badgeText, styles[`badgeText_${tone}`]]}>{label}</Text></View>;
}

export function PortalEmptyState({ title, message, icon = 'file-tray-outline', action }: { title: string; message: string; icon?: string; action?: React.ReactNode }) {
  return (
    <View style={styles.emptyState} accessibilityLiveRegion="polite">
      <View style={styles.emptyIcon}><Ionicons name={icon as any} size={24} color={portalTheme.colors.navy} /></View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: portalTheme.density.controlHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: portalTheme.radius.md, borderWidth: 1, paddingHorizontal: 14 },
  button_primary: { backgroundColor: portalTheme.colors.navy, borderColor: portalTheme.colors.navy },
  button_secondary: { backgroundColor: portalTheme.colors.surface, borderColor: portalTheme.colors.borderStrong },
  button_danger: { backgroundColor: portalTheme.colors.danger, borderColor: portalTheme.colors.danger },
  button_quiet: { backgroundColor: 'transparent', borderColor: 'transparent' },
  buttonHovered: { borderColor: portalTheme.colors.coral },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.48 },
  buttonLabel: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '800' },
  buttonLabelOnColor: { color: '#FFFFFF' },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: portalTheme.radius.md, borderWidth: 1, borderColor: portalTheme.colors.border, backgroundColor: portalTheme.colors.surface },
  iconButtonSelected: { backgroundColor: portalTheme.colors.coralSoft, borderColor: portalTheme.colors.coral },
  card: { backgroundColor: portalTheme.colors.surface, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.md, padding: portalTheme.spacing.lg },
  page: { width: '100%', gap: portalTheme.spacing.lg },
  toolbar: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: portalTheme.spacing.sm },
  fieldGroup: { gap: 6 },
  fieldLabel: { ...portalTheme.typography.label, color: portalTheme.colors.text },
  field: { minHeight: portalTheme.density.controlHeight, borderWidth: 1, borderColor: portalTheme.colors.borderStrong, borderRadius: portalTheme.radius.md, backgroundColor: portalTheme.colors.surface, color: portalTheme.colors.text, fontSize: 14, paddingHorizontal: 12, outlineStyle: 'none' } as any,
  fieldMultiline: { minHeight: 96, paddingTop: 10, textAlignVertical: 'top' },
  fieldError: { ...portalTheme.typography.caption, color: portalTheme.colors.danger },
  badge: { alignSelf: 'flex-start', minHeight: 25, justifyContent: 'center', borderRadius: 999, paddingHorizontal: 9, backgroundColor: portalTheme.colors.surfaceMuted },
  badge_neutral: { backgroundColor: portalTheme.colors.surfaceMuted },
  badge_success: { backgroundColor: portalTheme.colors.successSoft },
  badge_warning: { backgroundColor: portalTheme.colors.warningSoft },
  badge_danger: { backgroundColor: portalTheme.colors.dangerSoft },
  badgeText: { fontSize: 11, fontWeight: '900', color: portalTheme.colors.muted },
  badgeText_neutral: { color: portalTheme.colors.muted },
  badgeText_success: { color: portalTheme.colors.success },
  badgeText_warning: { color: portalTheme.colors.warning },
  badgeText_danger: { color: portalTheme.colors.danger },
  emptyState: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  emptyIcon: { width: 48, height: 48, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft },
  emptyTitle: { ...portalTheme.typography.sectionTitle, color: portalTheme.colors.text, textAlign: 'center' },
  emptyMessage: { ...portalTheme.typography.body, color: portalTheme.colors.muted, textAlign: 'center', maxWidth: 460 },
});
