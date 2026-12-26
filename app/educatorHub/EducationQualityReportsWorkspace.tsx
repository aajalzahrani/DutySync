import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import DutySyncDateRangeCalendar from '../components/DutySyncDateRangeCalendar';
import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import { colors } from '../theme';
import Ionicons from '../icons/DutySyncIonicons';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from '../navigation/navigationBackPolicy';
import { useAppSession } from '../session/AppSessionContext';
import { riyadhDateKey } from '../events/eventDateRange';
import { EducatorHubHero } from './EducatorHubUI';
import { loadEducationQualityReport } from './educatorHubService';
import { educationQualityEvidenceStatusLabel } from './educationQualityTypes';
import type { EducationQualityReport, EducationQualityRow, EducationQualityField, EducationQualityEvidence } from './educationQualityTypes';

const CRITERIA: readonly { key: EducationQualityField; label: string }[] = [
  { key: 'assignmentQuality', label: 'Assignment Justification' },
  { key: 'statisticsAccuracy', label: 'Statistics Accuracy' },
  { key: 'preceptorComments', label: 'Preceptor Comments' },
];
const GROUPS = [
  { key: 'preceptor', label: 'Preceptor' },
  { key: 'orientee', label: 'Orientee' },
  { key: 'educator', label: 'Educator' },
] as const;
type Group = (typeof GROUPS)[number]['key'];
function shiftDays(dateKey: string, offset: number) {
  const parsed = Date.parse(dateKey + 'T12:00:00Z');
  return new Date(parsed + offset * 86400000).toISOString().slice(0, 10);
}
function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function dateFromKey(value: string) {
  return new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)), 12);
}

export default function EducationQualityReportsWorkspace({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQualityReport);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const blocked = session.isViewAsActive || (session as any).isShowcaseActive === true;
  const todayKey = riyadhDateKey();
  const [startDate, setStartDate] = useState(shiftDays(todayKey, -29));
  const [endDate, setEndDate] = useState(todayKey);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [group, setGroup] = useState<Group>('preceptor');
  const [report, setReport] = useState<EducationQualityReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string>('');
  const [source, setSource] = useState<'all' | 'spot_check' | 'daily_statistics'>('all');
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } });

  async function runReport() {
    if (loading || blocked) return;
    setLoading(true);
    setError('');
    setSelected('');
    setReport(null);
    try {
      setReport(await loadEducationQualityReport({ startDate, endDate }));
    } catch (nextError) {
      console.log('Education Reports load error:', nextError);
      setError('Could not prepare this report. Try a shorter date range.');
    } finally {
      setLoading(false);
    }
  }
  function setPreset(days: number) {
    setStartDate(shiftDays(todayKey, 1 - days));
    setEndDate(todayKey);
    setReport(null);
    setSelected('');
  }
  const rows = report?.rows[group] || [];
  const selectedRow = rows.find((item) => item.id === selected);
  const evidence = (report?.evidence || []).filter((item) => {
    if (source !== 'all' && item.type !== source) return false;
    if (!selectedRow) return false;
    return group === 'preceptor' ? item.preceptorEmployeeId === selectedRow.id
      : group === 'educator' ? item.educatorEmployeeId === selectedRow.id
      : item.directoryId === selectedRow.id;
  });
  function openSource(item: EducationQualityEvidence) {
    if (item.type === 'spot_check') navigation.navigate('EducatorSpotCheckDetails', { user, directoryId: item.directoryId, spotCheckId: item.recordId });
    else navigation.navigate('EducatorHub', { user, mode: 'clinicalProgress', openDirectoryId: item.directoryId, openRecordId: item.recordId });
  }
  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>
        <EducatorHubHero eyebrow="CLINICAL EDUCATION" title="Education Reports" subtitle="Review Spot Checks, Daily Statistics and Preceptor quality." onBack={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })} />
        {blocked ? <EmptyBox title="Reports unavailable" subtitle="Open this page from your regular Educator Hub account." /> : <>
          <PremiumCard>
            <Text style={s.title}>Reporting period</Text>
            <Text style={s.meta}>Active Orientees only</Text>
            <View style={s.options}>
              {[7, 30, 90].map((days) => <TouchableOpacity key={days} style={s.option} accessibilityRole="button" onPress={() => setPreset(days)}><Text style={s.optionText}>Last {days} days</Text></TouchableOpacity>)}
              <TouchableOpacity style={s.option} accessibilityRole="button" onPress={() => setCalendarOpen(true)}><Text style={s.optionText}>Choose dates</Text></TouchableOpacity>
            </View>
            <Text style={s.period}>{startDate} — {endDate}</Text>
            {calendarOpen ? <DutySyncDateRangeCalendar mode="range" title="Report Period" subtitle="Choose dates to include." startDate={dateFromKey(startDate)} endDate={dateFromKey(endDate)} fallbackDate={dateFromKey(endDate)} maximumDate={dateFromKey(todayKey)} onApplyRange={(start, end) => { setStartDate(localDateKey(start)); setEndDate(localDateKey(end)); setReport(null); setSelected(''); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} /> : null}
            <TouchableOpacity style={[s.primaryButton, loading && s.disabled]} disabled={loading} onPress={() => void runReport()} accessibilityRole="button">
              {loading ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="analytics-outline" color="#FFFFFF" size={18} />}
              <Text style={s.primaryText}>{loading ? 'Preparing report...' : 'Generate Report'}</Text>
            </TouchableOpacity>
            {error ? <Text style={s.error}>{error}</Text> : null}
          </PremiumCard>
          {report ? <>
            <PremiumCard>
              <Text style={s.title}>Report overview</Text>
              <Text style={s.meta}>{report.activeOrienteeCount} active orientees · {report.period.startDate} to {report.period.endDate}</Text>
              <View style={s.overview}>
                <SummaryMetric label="Spot Checks" value={report.summary.spotChecks} />
                <SummaryMetric label="Daily Statistics" value={report.summary.dailyStatistics} />
                <SummaryMetric label="Quality Reviews" value={report.summary.qualityReviews} />
              </View>
            </PremiumCard>
            <PremiumCard>
              <Text style={s.title}>Group by</Text>
              <View style={s.options}>{GROUPS.map((item) => <TouchableOpacity key={item.key} style={[s.option, group === item.key && s.selectedOption]} onPress={() => {setGroup(item.key);setSelected('');}} accessibilityRole="button" accessibilityState={{selected:group===item.key}}><Text style={[s.optionText,group === item.key && s.selectedText]}>{item.label}</Text></TouchableOpacity>)}</View>
              {!rows.length ? <Text style={s.meta}>No records for this selection.</Text> : rows.map((item: EducationQualityRow) => <View key={item.id} style={s.personWrap}>
                <TouchableOpacity accessibilityRole="button" style={[s.personRow, selected === item.id && s.personSelected]} onPress={() => setSelected((current)=>current===item.id?'':item.id)}>
                  <View style={{ flex: 1, minWidth: 0 }}><Text style={s.personName} numberOfLines={2}>{item.name}</Text><Text style={s.meta}>{item.spotChecks} Spot Checks · {item.dailyStatistics} Daily Statistics · {item.qualityReviews} quality reviews</Text></View><Ionicons name={selected === item.id ? 'chevron-up' : 'chevron-down'} color={appearance.color(colors.navy, 'text')} size={18} />
                </TouchableOpacity>
                {selected === item.id ? <View style={s.personDetail}>
                  <Text style={s.meta}>{item.orienteeCount} orientees · {item.educatorCount} educators · {item.preceptorCount} preceptors</Text>
                  {item.historicalQualityReviews > 0 ? <Text style={s.meta}>{item.historicalQualityReviews} earlier quality reviews (previous criteria)</Text> : null}
                  {item.lateProcessing.autoProcessed > 0 ? <View style={s.qualityRow}>
                    <Text style={s.metricLabel}>Late Preceptor Processing</Text>
                    <Text style={s.qualityValue}>{item.lateProcessing.autoProcessed} auto-processed</Text>
                    <Text style={s.meta}>{item.lateProcessing.justified} justified · {item.lateProcessing.unjustified} unjustified · {item.lateProcessing.notRecorded} without review</Text>
                    <Text style={s.meta}>{item.lateProcessing.technicalMissed || 0} technical missed · {item.lateProcessing.missed || 0} missed · {item.lateProcessing.unclassified || 0} historical unclassified</Text>
                  </View> : null}
                  {CRITERIA.map((criterion) => {
                    const metric=item.quality[criterion.key];
                    return <View key={criterion.key} style={s.qualityRow}><Text style={s.metricLabel}>{criterion.label}</Text><Text style={s.qualityValue}>{metric.rate===null?'No current ratings':`${metric.rate}% ${criterion.key === 'statisticsAccuracy' ? 'valid' : 'justified'}`}</Text><Text style={s.meta}>{metric.rated} current reviews{metric.notAssessed > 0 ? ` · ${metric.notAssessed} earlier ratings excluded` : ''}</Text></View>;
                  })}
                  <Text style={[s.title,{marginTop:10}]}>Review History</Text>
                  <View style={s.options}>{([['all','All'],['spot_check','Spot Check'],['daily_statistics','Daily Statistics']] as const).map(([key,label]) => <TouchableOpacity key={key} style={[s.option,source===key&&s.selectedOption]} onPress={()=>setSource(key)}><Text style={[s.optionText,source===key&&s.selectedText]}>{label}</Text></TouchableOpacity>)}</View>
                  {evidence.slice(0, 40).map((entry) => <TouchableOpacity key={`${entry.type}:${entry.directoryId}:${entry.recordId}`} style={s.sourceRow} onPress={()=>openSource(entry)} accessibilityRole="button"><View style={{flex:1,minWidth:0}}><Text style={s.personName}>{entry.type === 'spot_check' ? 'Spot Check' : 'Daily Statistics'} · {entry.dateKey}</Text><Text style={s.meta}>{entry.orienteeName} · {educationQualityEvidenceStatusLabel(entry.type, entry.status)}</Text>{entry.quality ? <Text style={s.meta}>Quality review recorded</Text> : null}{entry.preceptorAutoProcessed ? <Text style={s.meta}>Late Preceptor Processing · {entry.latePreceptorProcessing?.decision === 'justified' ? 'Justified' : entry.latePreceptorProcessing?.decision === 'unjustified' ? 'Unjustified' : 'Without review'}</Text> : null}{entry.preceptorAutoProcessed && entry.latePreceptorProcessing?.comment ? <Text style={s.meta}>{entry.latePreceptorProcessing.comment}</Text> : null}</View><Ionicons name="chevron-forward" color={appearance.color(colors.mutedText, 'secondary')} size={17}/></TouchableOpacity>)}
                  {evidence.length > 40 ? <Text style={s.meta}>Showing 40 of {evidence.length} records. Narrow the date range for a shorter list.</Text> : null}
                </View> : null}
              </View>)}
            </PremiumCard>
          </> : null}
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

function SummaryMetric({label,value}:{label:string;value:number}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQualityReport);
  const s = appearance.styles;
  return <View style={s.metric}><Text style={s.metricValue}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}
const baseReviewedStyles=StyleSheet.create({
  scroll:{paddingHorizontal:16,paddingBottom:40,gap:10},
  title:{color:colors.text,fontSize:15,fontWeight:'900',marginBottom:4},
  meta:{color:colors.mutedText,fontSize:10.5,lineHeight:16,marginTop:3},
  period:{color:colors.text,fontSize:11,fontWeight:'800',marginTop:9,marginBottom:9},
  options:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:10},
  option:{minHeight:44,borderRadius:12,backgroundColor:'#F2F3F7',paddingHorizontal:12,alignItems:'center',justifyContent:'center'},
  selectedOption:{backgroundColor:'#6651C7'},
  optionText:{color:colors.text,fontSize:10.5,fontWeight:'800'},
  selectedText:{color:'#FFFFFF'},
  primaryButton:{minHeight:50,backgroundColor:'#2F7659',borderRadius:14,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8},
  primaryText:{color:'#FFFFFF',fontSize:12,fontWeight:'900'},
  disabled:{opacity:0.6},
  error:{color:'#A8473D',fontSize:11,marginTop:9},
  overview:{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:10},
  metric:{flexGrow:1,flexBasis:80,borderRadius:13,backgroundColor:'#F6F7FA',padding:10,alignItems:'center'},
  metricValue:{color:colors.text,fontSize:20,fontWeight:'900'},
  metricLabel:{color:colors.mutedText,fontSize:10,fontWeight:'700'},
  personWrap:{borderTopWidth:1,borderTopColor:'#EDF0F3',marginTop:9},
  personRow:{minHeight:58,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:12},
  personSelected:{backgroundColor:'#F8F7FC'},
  personName:{fontSize:11.5,fontWeight:'800',color:colors.text},
  personDetail:{paddingVertical:10,paddingHorizontal:8},
  qualityRow:{borderTopWidth:1,borderTopColor:'#F0F0F3',paddingVertical:10},
  qualityValue:{color:'#6651C7',fontSize:12.5,fontWeight:'900',marginTop:4},
  sourceRow:{minHeight:54,paddingVertical:9,flexDirection:'row',alignItems:'center',borderTopWidth:1,borderTopColor:'#EBEEF2',gap:10},
});
