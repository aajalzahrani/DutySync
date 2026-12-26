import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';

type Props = {
  orienteeName: string;
  preceptorName?: string;
  preceptorEmployeeId?: string;
  assignedEducatorName?: string;
  requiresTrainer?: boolean;
  compact?: boolean;
};

type PersonProps = {
  label: string;
  name: string;
  icon: string;
  tone: 'orientee' | 'preceptor' | 'educator';
  compact?: boolean;
};

const toneStyles = {
  orientee: { bg: '#EDF6FB', iconBg: '#DBEEF7', icon: '#17677A' },
  preceptor: { bg: '#F3F0FF', iconBg: '#E5DFFE', icon: '#6651C7' },
  educator: { bg: '#EDF8F2', iconBg: '#DDF1E6', icon: '#2F7659' },
};

function Person({ label, name, icon, tone, compact }: PersonProps) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalIdentity);
  const s = appearance.styles;
  const palette = toneStyles[tone];
  return (
    <View style={[s.person, { backgroundColor: appearance.color(palette.bg, 'surface') }, compact && s.personCompact]}>
      <View style={[s.icon, { backgroundColor: palette.iconBg }]}><Ionicons name={icon as any} size={15} color={palette.icon} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.label}>{label}</Text>
        <Text style={s.name} numberOfLines={2}>{name || 'Not assigned'}</Text>
      </View>
    </View>
  );
}

export default function DailyClinicalIdentityStrip({ orienteeName, preceptorName, preceptorEmployeeId, assignedEducatorName, requiresTrainer = true, compact = false }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalIdentity);
  const s = appearance.styles;
  return (
    <View style={[s.wrap, compact && s.wrapCompact]}>
      <Person label="ORIENTEE" name={orienteeName || 'Orientee'} icon="person-outline" tone="orientee" compact={compact} />
      <Person label="PRECEPTOR" name={requiresTrainer ? ([preceptorName || 'Not assigned', preceptorEmployeeId ? `ID ${preceptorEmployeeId}` : ''].filter(Boolean).join(' · ')) : 'Not required'} icon="medkit-outline" tone="preceptor" compact={compact} />
      <Person label="ASSIGNED EDUCATOR" name={assignedEducatorName || 'Not assigned'} icon="school-outline" tone="educator" compact={compact} />
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wrapCompact: { gap: 7 },
  person: { flexGrow: 1, flexBasis: 180, minHeight: 66, borderRadius: 18, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9 },
  personCompact: { flexBasis: 145, minHeight: 62, paddingHorizontal: 9 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: .65 },
  name: { color: colors.text, fontSize: 10.6, lineHeight: 14, fontWeight: '900', marginTop: 3 },
});
