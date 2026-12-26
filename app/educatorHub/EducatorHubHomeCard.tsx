import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { roleKey } from '../DutySyncUI';
import { buildDashboardTimeContext } from '../dashboard/dashboardContext';
import { canonicalEmployeeId } from '../employeeAccess';
import { isEducation9DCode } from '../scheduleCodeContract';
import type { RosterItem } from '../useRoster';
import type { EducatorHubAccessReason } from './educatorHubTypes';

const EDUCATION_WEEKEND_MIN_9D_DAYS = 3;

function educationWeekendWorkweekDateKeys(dateKey: string): string[] {
  const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return [];
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
  const weekday = date.getUTCDay();
  if (weekday !== 5 && weekday !== 6) return [];
  const sundayOffset = weekday === 5 ? -5 : -6;
  return Array.from({ length: 5 }, (_, index) => {
    const next = new Date(date.getTime() + (sundayOffset + index) * 86400000);
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  });
}

export function canUseEducatorHubFromHomeContext(input: {
  user: any;
  employeeId: string;
  role: string;
  rosterItems: RosterItem[];
  now?: Date;
}): { allowed: boolean; reason: EducatorHubAccessReason | null; weekendCoverage?: boolean; education9DDays?: number } {
  if (roleKey(input.role || input.user?.role) === 'owner') return { allowed: true, reason: 'owner' };
  let employeeId = '';
  try {
    employeeId = canonicalEmployeeId(input.employeeId || input.user?.employeeIdNormalized || input.user?.employeeId || input.user?.id || '');
  } catch {
    employeeId = '';
  }
  if (employeeId === '8994') return { allowed: true, reason: 'employee_8994' };
  const todayDateKey = buildDashboardTimeContext(input.now || new Date()).riyadhCalendarDateKey;
  const todayRows = (input.rosterItems || []).filter((item) => item.date === todayDateKey);
  const hasEducationDuty = todayRows.some((item) => isEducation9DCode(item.shiftCode));
  if (hasEducationDuty) return { allowed: true, reason: 'education_9d' };

  const weekDateKeys = educationWeekendWorkweekDateKeys(todayDateKey);
  if (weekDateKeys.length) {
    const workweek = new Set(weekDateKeys);
    const unique9DDates = new Set(
      (input.rosterItems || [])
        .filter((item) => workweek.has(item.date) && isEducation9DCode(item.shiftCode))
        .map((item) => item.date),
    );
    const education9DDays = unique9DDates.size;
    if (education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS) {
      return { allowed: true, reason: 'education_9d', weekendCoverage: true, education9DDays };
    }
  }

  return { allowed: false, reason: null };
}

function ClinicalPathGraphic() {
  return (
    <View style={s.graphic} pointerEvents="none">
      <View style={s.pathLineA} />
      <View style={s.pathLineB} />
      <View style={[s.node, s.nodeA]}><Ionicons name="person-outline" size={17} color="#DDEAFF" /></View>
      <View style={[s.node, s.nodeB]}><Ionicons name="checkmark" size={18} color={colors.navy} /></View>
      <View style={[s.node, s.nodeC]}><Ionicons name="trending-up-outline" size={17} color="#E5F8EE" /></View>
    </View>
  );
}

export function EducatorHubHomeCard({ onPress, weekendCoverage = false, education9DDays = 0 }: { onPress: () => void; weekendCoverage?: boolean; education9DDays?: number }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel="Open Educator Hub">
      <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.card}>
        <View style={[s.copy, compact && s.copyCompact]}>
          <View style={s.kickerRow}>
            <Text style={s.kicker}>CLINICAL DEVELOPMENT</Text>
            {weekendCoverage && (
              <View style={s.weekendPill}>
                <Ionicons name="calendar-outline" size={10} color="#DDF7E9" />
                <Text style={s.weekendPillText}>WEEKEND {education9DDays}D</Text>
              </View>
            )}
          </View>
          <Text style={s.title}>Educator Hub</Text>
          <Text style={s.subtitle}>Spot checks, orientee progress & follow-up</Text>
          <View style={s.action}>
            <Text style={s.actionText}>Open workspace</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.navy} />
          </View>
        </View>
        {!compact && <ClinicalPathGraphic />}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: {
    minHeight: 144,
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 15,
    marginBottom: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#061B35',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 22,
    elevation: 4,
  },
  copy: { width: '72%', minWidth: 0, zIndex: 2 },
  copyCompact: { width: '100%' },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  kicker: { color: '#AFC9EE', fontSize: 9.5, fontWeight: '900', letterSpacing: 1.05 },
  weekendPill: { minHeight: 20, paddingHorizontal: 7, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(65,164,118,0.20)', borderWidth: 1, borderColor: 'rgba(155,229,192,0.22)' },
  weekendPillText: { color: '#DDF7E9', fontSize: 7.5, fontWeight: '900', letterSpacing: 0.75 },
  title: { color: '#FFFFFF', fontSize: 21, lineHeight: 25, fontWeight: '900', letterSpacing: 0, marginTop: 3 },
  subtitle: { color: '#D6E2F1', fontSize: 12.25, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  action: { marginTop: 11, minHeight: 40, paddingHorizontal: 12, borderRadius: 13, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, backgroundColor: colors.coral },
  actionText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  graphic: { position: 'absolute', right: 6, top: 13, width: 102, height: 116 },
  pathLineA: { position: 'absolute', width: 3, height: 50, right: 49, top: 28, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.19)', transform: [{ rotate: '36deg' }] },
  pathLineB: { position: 'absolute', width: 3, height: 47, right: 35, top: 60, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.19)', transform: [{ rotate: '-36deg' }] },
  node: { position: 'absolute', width: 34, height: 34, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  nodeA: { right: 54, top: 13, backgroundColor: 'rgba(78,121,189,0.42)' },
  nodeB: { right: 14, top: 50, backgroundColor: colors.coral },
  nodeC: { right: 55, bottom: 6, backgroundColor: 'rgba(60,155,115,0.54)' },
});
