import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, ui } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { DecisionBadge, EducatorHubHero, SectionHeading } from './educatorHub/EducatorHubUI';
import { loadEducatorSpotCheckDetails } from './educatorHub/educatorHubService';
import { SPOT_CHECK_TEMPLATE_V1 } from './educatorHub/spotCheckTemplateV1';
import type { OrienteeHubRecord, SpotCheckDetails } from './educatorHub/educatorHubTypes';

export default function EducatorSpotCheckDetailsScreen({ navigation, route }: any) {
  const session = useAppSession();
  const trainee = route?.params?.trainee as OrienteeHubRecord | undefined;
  const directoryId = String(route?.params?.directoryId || trainee?.directoryId || '').trim();
  const spotCheckId = String(route?.params?.spotCheckId || '').trim();
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const [item, setItem] = useState<SpotCheckDetails | null>(null);
  const [loading, setLoading] = useState(!blocked && !!directoryId && !!spotCheckId);
  const [error, setError] = useState('');

  useEffect(() => {
    if (blocked || !directoryId || !spotCheckId) return;
    let active = true;
    setLoading(true);
    loadEducatorSpotCheckDetails(directoryId, spotCheckId)
      .then((result) => { if (active) { setItem(result.item); setError(''); } })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Spot Check details load error:', loadError);
        setError(loadError?.message || 'Could not load this Spot Check.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [blocked, directoryId, spotCheckId]);

  const assessedByDomain = useMemo(() => SPOT_CHECK_TEMPLATE_V1.map((domain) => ({
    ...domain,
    assessed: domain.items.filter((definition) => item?.responses?.[definition.id]),
  })).filter((domain) => domain.assessed.length), [item]);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[s.scroll, { paddingBottom: 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.shell}>
          <EducatorHubHero
            eyebrow="SUBMITTED SPOT CHECK"
            title={trainee?.displayName || 'Spot Check'}
            subtitle={item ? `${item.dateKey}${item.shift ? ` · ${item.shift}` : ''}${item.section ? ` · ${item.section}` : ''}` : 'Read-only clinical record'}
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          />

          {blocked ? <EmptyBox title="Unavailable in preview" subtitle="Exit View As or Executive Showcase before opening clinical Spot Check records." /> : loading ? (
            <View style={s.loading}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading submitted Spot Check...</Text></View>
          ) : error ? (
            <EmptyBox title="Could not load Spot Check" subtitle={error} />
          ) : !item ? (
            <EmptyBox title="Spot Check unavailable" subtitle="This submitted record could not be resolved." />
          ) : (
            <>
              <PremiumCard style={s.summaryCard}>
                <View style={s.summaryTop}>
                  <View><Text style={s.eyebrow}>READ-ONLY RECORD</Text><Text style={s.title}>Clinical Spot Check</Text><Text style={s.meta}>Submitted {formatSubmitted(item.submittedAtMs)}</Text></View>
                  <DecisionBadge decision={item.decision} />
                </View>
                <View style={s.stats}>
                  <Stat value={item.doneCount} label="Done" color="#2B7655" />
                  <Stat value={item.reviewCount} label="Review" color="#B85247" />
                  <Stat value={`${item.workloadPercent}%`} label="Workload" color="#3D6FA8" />
                </View>
                <Info label="Date" value={item.dateKey} />
                <Info label="Shift" value={item.shift || 'Not entered'} />
                <Info label="Section" value={item.section || 'Not entered'} />
                <Info label="Category" value={item.category || 'Not entered'} />
                <Info label="Unit" value={item.unit || 'Not entered'} />
                <Info label="Preceptor" value={item.preceptorName ? `${item.preceptorName}${item.preceptorEmployeeId ? ` · ${item.preceptorEmployeeId}` : ''}` : item.preceptorEmail || 'Not selected'} />
                <Info label="Educator" value={item.educatorName || item.educatorEmail || 'Recorded educator'} />
                <Info label="Template" value={`Version ${item.templateVersion}`} last />
              </PremiumCard>

              <SectionHeading title="Assessment" subtitle="Assessed checklist items" icon="checkbox-outline" />
              {assessedByDomain.map((domain) => (
                <PremiumCard key={domain.id} style={s.domainCard}>
                  <View style={s.domainHeader}><View style={s.domainIcon}><Ionicons name="medical-outline" size={18} color="#6651C7" /></View><View style={{ flex: 1 }}><Text style={s.domainTitle}>{domain.label}</Text><Text style={s.domainMeta}>{domain.assessed.length} assessed item{domain.assessed.length === 1 ? '' : 's'}</Text></View></View>
                  {domain.assessed.map((definition, index) => {
                    const response = item.responses[definition.id];
                    const done = response.state === 'done';
                    return (
                      <View key={definition.id} style={[s.assessedRow, index < domain.assessed.length - 1 && s.divider]}>
                        <View style={[s.stateIcon, done ? s.doneIcon : s.reviewIcon]}><Ionicons name={done ? 'checkmark' : 'alert-outline'} size={16} color={done ? '#2B7655' : '#B85247'} /></View>
                        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.assessedLabel}>{definition.label}</Text><Text style={[s.stateText, { color: done ? '#2B7655' : '#B85247' }]}>{done ? 'Done' : 'To Be Reviewed'}</Text>{!!response.note && <Text style={s.noteText}>{response.note}</Text>}</View>
                      </View>
                    );
                  })}
                </PremiumCard>
              ))}

              <SectionHeading title="Notes & follow-up" subtitle="Submitted notes and next steps" icon="document-text-outline" />
              <ReadOnlyNote label="Additional observed activity" value={item.additionalObservedActivity} />
              <ReadOnlyNote label="Educator comments" value={item.educatorComments} />
              <ReadOnlyNote label="Assignments" value={item.assignments} />
              <ReadOnlyNote label="Preceptor's Recommendations" value={item.preceptorRecommendations} />
              <ReadOnlyNote label="Preceptee reflection and status" value={item.precepteeReflectionStatus} />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, color }: { value: number | string; label: string; color: string }) {
  return <View style={s.stat}><Text style={[s.statValue, { color }]}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>;
}

function Info({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return <View style={[s.info, !last && s.divider]}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue}>{value}</Text></View>;
}

function ReadOnlyNote({ label, value }: { label: string; value: string }) {
  return <PremiumCard style={s.noteCard}><Text style={s.noteLabel}>{label}</Text><Text style={value ? s.noteValue : s.noteEmpty}>{value || 'No entry'}</Text></PremiumCard>;
}

function formatSubmitted(value: number) {
  if (!value) return 'time unavailable';
  return new Date(value).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  shell: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  loading: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '700' },
  summaryCard: { marginBottom: 16 },
  summaryTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  eyebrow: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  title: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 3 },
  meta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 3 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 15, marginBottom: 7 },
  stat: { flex: 1, minHeight: 64, borderRadius: 17, backgroundColor: '#FBF8F4', alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 20, fontWeight: '900' },
  statLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 2 },
  info: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: '#F0ECE7' },
  infoLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  infoValue: { color: colors.text, fontSize: 12, fontWeight: '900', textAlign: 'right', maxWidth: '62%' },
  domainCard: { marginBottom: 10 },
  domainHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, marginBottom: 4 },
  domainIcon: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  domainTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  domainMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  assessedRow: { flexDirection: 'row', gap: 10, paddingVertical: 12 },
  stateIcon: { width: 34, height: 34, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  doneIcon: { backgroundColor: '#EEF8F1' },
  reviewIcon: { backgroundColor: '#FFF1EC' },
  assessedLabel: { color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '800' },
  stateText: { fontSize: 10.5, fontWeight: '900', marginTop: 4 },
  noteText: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', marginTop: 4 },
  noteCard: { marginBottom: 10 },
  noteLabel: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  noteValue: { color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 7 },
  noteEmpty: { color: colors.mutedText, fontSize: 12, fontStyle: 'italic', fontWeight: '700', marginTop: 7 },
});
