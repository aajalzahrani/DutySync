import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  ViewStyle,
  TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius, shadow } from './theme';

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

export function getInitials(name?: string) {
  const value = String(name || 'DutySync').trim();
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function formatHumanDate(value?: any, opts?: Intl.DateTimeFormatOptions) {
  if (!value) return 'Not available';
  let date: Date;
  if (typeof value === 'string') date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  else if (value?.toDate) date = value.toDate();
  else if (typeof value?.seconds === 'number') date = new Date(value.seconds * 1000);
  else date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(value?: any) {
  if (!value) return 'Not available';
  let date: Date;
  if (value?.toDate) date = value.toDate();
  else if (typeof value?.seconds === 'number') date = new Date(value.seconds * 1000);
  else date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function roleKey(role?: string) {
  const raw = String(role || 'employee').trim().toLowerCase();
  const value = raw.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  if (['owner', 'own', 'admin'].includes(value)) return 'owner';
  if (['operation', 'operations', 'ops', 'operator'].includes(value)) return 'operation';
  if (['line_manager', 'linemanager', 'line_manger', 'lm', 'manager'].includes(value)) return 'line_manager';
  if (['supervisor', 'sup', 'shift_supervisor'].includes(value)) return 'supervisor';
  if (['orientee', 'orientees', 'trainee', 'trainees', 'student'].includes(value)) return 'orientee';
  if (['employee', 'emp', 'staff', 'user'].includes(value)) return 'employee';

  return 'employee';
}

export function isManagementRole(role?: string) {
  return ['owner', 'line_manager', 'operation'].includes(roleKey(role));
}

export function canUseDashboard(role?: string) {
  return ['owner', 'line_manager', 'operation', 'supervisor'].includes(roleKey(role));
}

export function AppHeader({ title, subtitle, user, onBell, unreadCount = 0 }: any) {
  return (
    <View style={ui.header}>
      <View style={ui.brandRow}>
        <LinearGradient colors={[colors.navy, colors.navySoft]} style={ui.logo}>
          <Text style={ui.logoText}>{title === 'DutySync' ? 'DS' : getInitials(user?.fullName || title)}</Text>
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text style={ui.kicker}>DutySync</Text>
          <Text numberOfLines={1} style={ui.headerTitle}>{title}</Text>
          {!!subtitle && <Text numberOfLines={1} style={ui.headerSub}>{subtitle}</Text>}
        </View>
      </View>
      {!!onBell && (
        <TouchableOpacity style={ui.bell} onPress={onBell} activeOpacity={0.85} delayPressIn={0} hitSlop={TAP_HIT_SLOP}>
          <Ionicons name="notifications-outline" size={22} color={colors.text} />
          {unreadCount > 0 && (
            <View style={ui.badge}><Text style={ui.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

export function PremiumCard({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[ui.card, style]}>{children}</View>;
}

export function SectionTitle({ title, action, onPress }: any) {
  return (
    <View style={ui.sectionTitleRow}>
      <Text style={ui.sectionTitle}>{title}</Text>
      {!!action && (
        <TouchableOpacity onPress={onPress} activeOpacity={0.85} delayPressIn={0} hitSlop={TAP_HIT_SLOP}>
          <Text style={ui.sectionAction}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function StatusBadge({ status }: { status?: string }) {
  const value = String(status || 'Pending');
  const lower = value.toLowerCase();
  let cfg = { bg: colors.amberSoft, color: colors.amber };
  if (lower.includes('approved') || lower.includes('confirmed')) cfg = { bg: colors.sageSoft, color: colors.sage };
  if (lower.includes('rejected') || lower.includes('cancelled')) cfg = { bg: colors.redSoft, color: colors.red };
  if (lower.includes('sent')) cfg = { bg: colors.purpleSoft, color: colors.purple };
  return <View style={[ui.statusBadge, { backgroundColor: cfg.bg }]}><Text style={[ui.statusText, { color: cfg.color }]}>{value}</Text></View>;
}

export function FieldRow({ label, value }: { label: string; value: any }) {
  return (
    <View style={ui.fieldRow}>
      <Text style={ui.fieldLabel}>{label}</Text>
      <Text numberOfLines={2} style={ui.fieldValue}>{String(value ?? 'Not available')}</Text>
    </View>
  );
}

export function ActionTile({ icon, title, subtitle, onPress, tone = 'coral' }: any) {
  const toneMap: any = {
    coral: { bg: colors.coralSoft, fg: colors.coral },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  };
  const t = toneMap[tone] || toneMap.coral;
  return (
    <TouchableOpacity style={ui.actionTile} onPress={onPress} activeOpacity={0.85} delayPressIn={0}>
      <View style={[ui.actionIcon, { backgroundColor: t.bg }]}>
        <Ionicons name={icon} size={22} color={t.fg} />
      </View>
      <Text style={ui.actionTitle}>{title}</Text>
      {!!subtitle && <Text style={ui.actionSub}>{subtitle}</Text>}
    </TouchableOpacity>
  );
}


export function EmptyBox({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <PremiumCard style={{ alignItems: 'center', paddingVertical: 26 }}>
      <Text style={ui.emptyTitle}>{title}</Text>
      {!!subtitle && <Text style={ui.emptySub}>{subtitle}</Text>}
    </PremiumCard>
  );
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream, paddingTop: Platform.OS === 'ios' ? 12 : 0 },
  scroll: { paddingHorizontal: 18, paddingTop: Platform.OS === 'ios' ? 14 : 16, paddingBottom: 120 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, gap: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  logo: { width: 52, height: 52, borderRadius: 20, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  logoText: { color: '#fff', fontWeight: '900', fontSize: 18 },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  headerTitle: { color: colors.text, fontSize: 28, fontWeight: '900', letterSpacing: -0.7 },
  headerSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 2 },
  bell: { width: 48, height: 48, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  badge: { position: 'absolute', right: -2, top: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: colors.cream },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '900' },
  card: { backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 18, marginBottom: 14, ...shadow.soft },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 21, fontWeight: '900', color: colors.text, letterSpacing: -0.3 },
  sectionAction: { color: colors.coral, fontSize: 14, fontWeight: '900' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 13, alignSelf: 'flex-start' },
  statusText: { fontSize: 12, fontWeight: '900' },
  fieldRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  fieldLabel: { color: colors.mutedText, fontSize: 13, fontWeight: '800', flex: 1 },
  fieldValue: { color: colors.text, fontSize: 13, fontWeight: '900', textAlign: 'right', flex: 1.3 },
  actionTile: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 18, ...shadow.soft },
  actionIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  actionTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  actionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 5, lineHeight: 18 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  emptySub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  adBanner: { marginTop: 8, marginBottom: 18, minHeight: 64, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, ...shadow.soft },
  adBadge: { backgroundColor: colors.coralSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  adBadgeText: { color: colors.coral, fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  adTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  adSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 2 },
});
