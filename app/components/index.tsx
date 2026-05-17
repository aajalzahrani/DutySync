// app/components/index.tsx
import React from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, ViewStyle, TextStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius, spacing, typography, shadow,
         common, statusConfig, requestTypeConfig,
         RequestStatus, RequestType } from '../theme';

//  Primary Button 
interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  icon?: string;
}
export function PrimaryButton({ label, onPress, loading, disabled, style, icon }: PrimaryButtonProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      style={[styles.btnWrap, shadow.blue, style]}
    >
      <LinearGradient
        colors={['#1A56DB', '#2563EB']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.btnGradient}
      >
        {loading ? (
          <ActivityIndicator color="#fff" size="small" />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.btnText}>{label}</Text>
            {icon && <Text style={styles.btnText}>{icon}</Text>}
          </View>
        )}
      </LinearGradient>
    </TouchableOpacity>
  );
}

//  Card 
interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
}
export function Card({ children, style, onPress }: CardProps) {
  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.75} style={[common.card, style]}>
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={[common.card, style]}>{children}</View>;
}

//  Status Badge 
export function StatusBadge({ status }: { status: RequestStatus }) {
  const cfg = statusConfig[status];
  return (
    <View style={[styles.badge, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      <Text style={[styles.badgeText, { color: cfg.color }]}>{cfg.label}</Text>
    </View>
  );
}

//  Request Card 
interface RequestCardProps {
  type: RequestType;
  title?: string;
  employee: string;
  date: string;
  status: RequestStatus;
  onPress: () => void;
}
export function RequestCard({ type, title, employee, date, status, onPress }: RequestCardProps) {
  const typeCfg = requestTypeConfig[type];
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} style={styles.reqCard}>
      <View style={[styles.reqIconWrap, { backgroundColor: typeCfg.bg }]}>
        <Text style={{ fontSize: 18 }}>{typeCfg.emoji}</Text>
      </View>
      <View style={styles.reqInfo}>
        <Text style={styles.reqTitle} numberOfLines={1}>
          {title || typeCfg.label}
        </Text>
        <Text style={styles.reqMeta}>{employee}  {date}</Text>
      </View>
      <StatusBadge status={status} />
    </TouchableOpacity>
  );
}

//  Section Header 
interface SectionHeaderProps {
  title: string;
  action?: string;
  onAction?: () => void;
}
export function SectionHeader({ title, action, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.sectionRow}>
      <Text style={common.sectionTitle}>{title}</Text>
      {action && (
        <TouchableOpacity onPress={onAction}>
          <Text style={styles.sectionLink}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

//  Stat Card 
interface StatCardProps {
  value: number;
  label: string;
  barColor: string;
  barWidth: string; // e.g. '70%'
}
export function StatCard({ value, label, barColor, barWidth }: StatCardProps) {
  return (
    <View style={[common.card, styles.statCard]}>
      <Text style={styles.statNum}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
      <View style={styles.statBarTrack}>
        <View style={[styles.statBar, { backgroundColor: barColor, width: barWidth as any }]} />
      </View>
    </View>
  );
}

//  Field Input 
interface FieldInputProps {
  label: string;
  value?: string;
  placeholder?: string;
  onPress?: () => void;
  suffix?: string;
  icon?: string;
  focused?: boolean;
  style?: ViewStyle;
}
export function FieldInput({ label, value, placeholder, onPress, suffix, icon, focused, style }: FieldInputProps) {
  return (
    <View style={style}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={onPress ? 0.75 : 1}
        style={[styles.fieldWrap, focused && styles.fieldFocused]}
      >
        {icon && <Text style={styles.fieldIcon}>{icon}</Text>}
        <Text style={[styles.fieldText, !value && styles.fieldPlaceholder]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        {suffix && <Text style={styles.fieldSuffix}>{suffix}</Text>}
      </TouchableOpacity>
    </View>
  );
}

//  FAB 
export function FAB({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={[styles.fab, shadow.blue]}>
      <LinearGradient
        colors={['#1A56DB', '#38BDF8']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.fabGradient}
      >
        <Text style={styles.fabIcon}>+</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

//  Empty State 
export function EmptyState({ icon, title, subtitle }: { icon: string; title: string; subtitle?: string }) {
  return (
    <View style={styles.emptyWrap}>
      <Text style={styles.emptyIcon}>{icon}</Text>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle && <Text style={styles.emptySub}>{subtitle}</Text>}
    </View>
  );
}

//  Back Button 
export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} style={styles.backBtn}>
      <Text style={styles.backIcon}></Text>
    </TouchableOpacity>
  );
}

//  Styles 
const styles = StyleSheet.create({
  btnWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  btnGradient: {
    paddingVertical: 15,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  btnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },

  badge: {
    borderWidth: 1,
    borderRadius: radius.xs,
    paddingHorizontal: 9,
    paddingVertical: 3,
    flexShrink: 0,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  reqCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  reqIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  reqInfo: {
    flex: 1,
    minWidth: 0,
  },
  reqTitle: {
    ...typography.h4,
    color: colors.white,
  },
  reqMeta: {
    ...typography.caption,
    color: colors.muted,
    marginTop: 2,
  },

  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginBottom: 10,
  },
  sectionLink: {
    ...typography.caption,
    color: colors.accent,
  },

  statCard: {
    flex: 1,
    padding: 12,
  },
  statNum: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
  },
  statLabel: {
    ...typography.label,
    color: colors.muted,
    marginTop: 2,
  },
  statBarTrack: {
    height: 3,
    backgroundColor: colors.border,
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden',
  },
  statBar: {
    height: 3,
    borderRadius: 2,
  },

  fieldLabel: {
    ...typography.label,
    color: colors.muted,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  fieldWrap: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fieldFocused: {
    borderColor: 'rgba(56,189,248,0.5)',
    backgroundColor: 'rgba(56,189,248,0.05)',
  },
  fieldIcon: { fontSize: 15 },
  fieldText: {
    flex: 1,
    ...typography.body,
    color: colors.white,
  },
  fieldPlaceholder: { color: 'rgba(127,163,200,0.45)' },
  fieldSuffix: { ...typography.caption, color: colors.muted },

  fab: {
    position: 'absolute',
    bottom: 84,
    right: 20,
    width: 52,
    height: 52,
    borderRadius: radius.md,
    overflow: 'hidden',
    zIndex: 10,
  },
  fabGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabIcon: { color: '#fff', fontSize: 26, fontWeight: '300', lineHeight: 30 },

  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: 10,
  },
  emptyIcon:  { fontSize: 40, marginBottom: 6 },
  emptyTitle: { ...typography.h4, color: colors.white, textAlign: 'center' },
  emptySub:   { ...typography.caption, color: colors.muted, textAlign: 'center' },

  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: { color: colors.white, fontSize: 16, fontWeight: '600' },
});
