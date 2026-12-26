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
import Ionicons from './icons/DutySyncIonicons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius, shadow } from './theme';
import { canUseDashboard as roleCanUseDashboard, isManagementRole as roleIsManagementRole, roleKey as sharedRoleKey } from './roles';
import { goBackOrFallback, type NavigationFallback } from './navigation/navigationBackPolicy';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { adaptPremiumSharedStyles } from './appearance/premiumSharedStyles';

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
  return sharedRoleKey(role);
}

export function isManagementRole(role?: string) {
  return roleIsManagementRole(role);
}

export function canUseDashboard(role?: string) {
  return roleCanUseDashboard(role);
}

export function AppHeader({
  title,
  subtitle,
  user,
  onBell,
  unreadCount = 0,
  navigation,
  backFallback,
  showBack = false,
}: {
  title: string;
  subtitle?: string;
  user?: any;
  onBell?: () => void;
  unreadCount?: number;
  navigation?: any;
  backFallback?: NavigationFallback;
  showBack?: boolean;
}) {
  const ui = useDutySyncUI();
  return (
    <View style={ui.header}>
      {showBack && (
        <TouchableOpacity
          style={ui.headerBack}
          onPress={() => goBackOrFallback(navigation, backFallback)}
          activeOpacity={0.85}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={ui.headerTitle.color} />
        </TouchableOpacity>
      )}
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
          <Ionicons name="notifications-outline" size={22} color={ui.headerTitle.color} />
          {unreadCount > 0 && (
            <View style={ui.badge}><Text style={ui.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

export function PremiumCard({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const ui = useDutySyncUI();
  return <View style={[ui.card, style]}>{children}</View>;
}

export function SectionTitle({ title, action, onPress }: any) {
  const ui = useDutySyncUI();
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

export function StatusBadge({ status, highContrast = false }: { status?: string; highContrast?: boolean }) {
  const { palette, resolved } = usePremiumAppearance();
  const value = String(status || 'Pending');
  const lower = value.toLowerCase();
  const readable = {
    amber: '#8F5A00',
    sage: '#2B7655',
    red: '#B9443A',
  };
  let cfg = { bg: colors.amberSoft, color: highContrast ? readable.amber : colors.amber };
  if (lower.includes('approved') || lower.includes('confirmed')) cfg = { bg: colors.sageSoft, color: highContrast ? readable.sage : colors.sage };
  if (lower.includes('rejected') || lower.includes('cancelled')) cfg = { bg: colors.redSoft, color: highContrast ? readable.red : colors.red };
  if (lower.includes('sent')) cfg = { bg: colors.purpleSoft, color: colors.purple };
  if (resolved === 'dark') {
    cfg = {bg:'#3D2F18',color:palette.warning};
    if (lower.includes('approved') || lower.includes('confirmed')) cfg={bg:'#123B31',color:palette.success};
    if (lower.includes('rejected') || lower.includes('cancelled')) cfg={bg:'#4B242A',color:'#FFA49D'};
    if (lower.includes('sent')) cfg={bg:'#352E55',color:'#D2C4FF'};
  }
  return <View style={[ui.statusBadge, { backgroundColor: cfg.bg }]}><Text style={[ui.statusText, { color: cfg.color, fontSize: highContrast ? 13 : 12 }]}>{value}</Text></View>;
}

export function FieldRow({ label, value }: { label: string; value: any }) {
  const ui = useDutySyncUI();
  return (
    <View style={ui.fieldRow}>
      <Text style={ui.fieldLabel}>{label}</Text>
      <Text numberOfLines={2} style={ui.fieldValue}>{String(value ?? 'Not available')}</Text>
    </View>
  );
}

export function ActionTile({ icon, title, subtitle, onPress, tone = 'coral' }: any) {
  const ui = useDutySyncUI();
  const { palette, resolved } = usePremiumAppearance();
  const toneMap: any = {
    coral: { bg: colors.coralSoft, fg: colors.coral },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  };
  const t = toneMap[tone] || toneMap.coral;
  if (resolved === 'dark') {
    const darkTones: Record<string, {bg:string;fg:string}> = {
      coral:{bg:palette.accentSoft,fg:palette.accent},sage:{bg:'#123B31',fg:palette.success},
      purple:{bg:'#352E55',fg:'#D2C4FF'},blue:{bg:'#153650',fg:'#9BCCFF'},
    };
    Object.assign(t,darkTones[tone] || darkTones.coral);
  }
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
  const ui = useDutySyncUI();
  return (
    <PremiumCard style={{ alignItems: 'center', paddingVertical: 26 }}>
      <Text style={ui.emptyTitle}>{title}</Text>
      {!!subtitle && <Text style={ui.emptySub}>{subtitle}</Text>}
    </PremiumCard>
  );
}

export function useDutySyncUI() {
  const { palette, resolved } = usePremiumAppearance();
  return React.useMemo(() => adaptPremiumSharedStyles(ui,palette,resolved),[palette,resolved]);
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream, paddingTop: Platform.OS === 'ios' ? 12 : 0 },
  scroll: { paddingHorizontal: 18, paddingTop: Platform.OS === 'ios' ? 14 : 16, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, gap: 12 },
  headerBack: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, ...shadow.soft },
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
  actionTitle: { color: colors.text, fontSize: 17, fontWeight: '900', flexShrink: 1 },
  actionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 5, lineHeight: 18 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  emptySub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  adBanner: { marginTop: 8, marginBottom: 18, minHeight: 64, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, ...shadow.soft },
  adBadge: { backgroundColor: colors.coralSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  adBadgeText: { color: colors.coral, fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  adTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  adSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 2 },
});
