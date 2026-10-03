import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import AdaptiveGrid from '../components/AdaptiveGrid';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';

function SpotGraphic() {
  return <View style={s.graphic} pointerEvents="none"><View style={[s.node, s.nodeA]}><Ionicons name="eye-outline" size={14} color="#D9E9FF" /></View><View style={s.lineA} /><View style={[s.node, s.nodeB]}><Ionicons name="checkmark" size={15} color="#FFFFFF" /></View><View style={s.lineB} /><View style={[s.node, s.nodeC]}><Ionicons name="pulse-outline" size={14} color="#E6F8EE" /></View></View>;
}
function SummativeGraphic() {
  return <View style={s.graphic} pointerEvents="none"><View style={s.scoreArc}><View style={s.scoreArcInner}><Ionicons name="ribbon-outline" size={18} color="#FFFFFF" /></View></View><View style={[s.dot, { top: 10, right: 8 }]} /><View style={[s.dot, { top: 32, right: 0 }]} /><View style={[s.dot, { top: 54, right: 8 }]} /><View style={[s.dot, { top: 74, right: 26 }]} /></View>;
}
function ClinicalProgressGraphic() {
  return <View style={s.graphic} pointerEvents="none"><View style={s.progressRing}><Ionicons name="analytics-outline" size={19} color="#FFFFFF" /></View><View style={[s.progressBar, { height: 24, left: 7 }]} /><View style={[s.progressBar, { height: 43, left: 26 }]} /><View style={[s.progressBar, { height: 62, left: 45 }]} /><View style={s.progressSpark}><Ionicons name="pulse-outline" size={14} color="#FFFFFF" /></View></View>;
}
function EventsGraphic() {
  return <View style={s.graphic} pointerEvents="none"><View style={[s.eventBar, { height: 58, left: 7, bottom: 7 }]} /><View style={[s.eventBar, { height: 38, left: 29, bottom: 7, opacity: 0.75 }]} /><View style={[s.eventBar, { height: 72, left: 51, bottom: 7, opacity: 0.92 }]} /><View style={s.eventPulse}><Ionicons name="calendar-outline" size={15} color="#FFFFFF" /></View></View>;
}
function AttendanceGraphic() {
  return <View style={s.graphic} pointerEvents="none"><View style={s.attendanceRing}><Ionicons name="time-outline" size={21} color="#FFFFFF" /></View><View style={s.attendanceLine} /><View style={s.attendanceBadge}><Ionicons name="checkmark" size={15} color="#FFFFFF" /></View></View>;
}

type ToolKind = 'spot' | 'summative' | 'clinical' | 'events' | 'attendance';
function ToolCard({ kind, onPress }: { kind: ToolKind; onPress: () => void }) {
  const summative = kind === 'summative';
  const clinical = kind === 'clinical';
  const events = kind === 'events';
  const attendance = kind === 'attendance';
  const title = attendance ? 'Attendance Control' : events ? 'Orientee Events' : clinical ? 'Statistics & Evaluation' : summative ? 'Summative Evaluation' : 'Spot Check';
  const accessibilityLabel = attendance ? 'Open Orientee Attendance Control' : events ? 'Open Orientee Events' : clinical ? 'Open Daily Statistics and Evaluation' : summative ? 'Open Summative Evaluation Center' : 'Open Spot Check Center';
  return <TouchableOpacity onPress={onPress} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={s.touch}>
    <LinearGradient colors={attendance ? ['#173B58', '#17677A', '#0D3049'] : events ? ['#123D3A', '#1F675D', '#0F312F'] : clinical ? ['#1A2858', '#3B5B91', '#173E5E'] : summative ? ['#2B235E', '#49358C', '#251D51'] : ['#071C38', '#0B2347', '#06172D']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.card}>
      <View style={s.orb} />
      <View style={s.icon}><Ionicons name={attendance ? 'time-outline' : events ? 'calendar-outline' : clinical ? 'analytics-outline' : summative ? 'ribbon-outline' : 'clipboard-outline'} size={22} color="#FFFFFF" /></View>
      {!events && <Text style={s.kicker}>{attendance ? 'ORIENTEE DUTY' : clinical ? 'DAILY STATISTICS' : summative ? 'SUMMATIVE ASSESSMENT' : 'CLINICAL OBSERVATION'}</Text>}
      <Text style={[s.title, events && s.eventsTitle]}>{title}</Text>
      <View style={s.footer}><Text style={s.action}>{events ? 'Open' : 'Open center'}</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></View>
      {attendance ? <AttendanceGraphic /> : events ? <EventsGraphic /> : clinical ? <ClinicalProgressGraphic /> : summative ? <SummativeGraphic /> : <SpotGraphic />}
    </LinearGradient>
  </TouchableOpacity>;
}

export default function EducatorHubToolCards({ onSpotCheck, onSummative, onClinicalProgress, onTraineeEvents, onAttendanceControl }: { onSpotCheck: () => void; onSummative: () => void; onClinicalProgress: () => void; onTraineeEvents: () => void; onAttendanceControl?: () => void }) {
  return <AdaptiveGrid minItemWidth={142} maxColumns={2} gap={10} testID="educator-hub-clinical-tools-grid">
    <ToolCard kind="spot" onPress={onSpotCheck} />
    <ToolCard kind="summative" onPress={onSummative} />
    <ToolCard kind="clinical" onPress={onClinicalProgress} />
    <ToolCard kind="events" onPress={onTraineeEvents} />
    {onAttendanceControl ? <ToolCard kind="attendance" onPress={onAttendanceControl} /> : null}
  </AdaptiveGrid>;
}

const s = StyleSheet.create({
  touch: { width: '100%', minHeight: 178 }, card: { flex: 1, minHeight: 178, borderRadius: 25, padding: 14, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }, orb: { position: 'absolute', width: 150, height: 150, borderRadius: 75, right: -68, top: -72, backgroundColor: 'rgba(255,255,255,0.07)' }, icon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' }, kicker: { color: '#BFD6F2', fontSize: 9.5, lineHeight: 11, fontWeight: '900', letterSpacing: 0.8, marginTop: 12 }, title: { color: '#FFFFFF', fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 4, maxWidth: '78%' }, eventsTitle: { marginTop: 14 }, footer: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 'auto', alignSelf: 'flex-start' }, action: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' }, graphic: { position: 'absolute', right: 8, bottom: 16, width: 76, height: 88 },
  node: { position: 'absolute', width: 28, height: 28, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }, nodeA: { right: 38, top: 2, backgroundColor: 'rgba(78,121,189,0.38)' }, nodeB: { right: 4, top: 31, backgroundColor: colors.coral }, nodeC: { right: 39, top: 59, backgroundColor: 'rgba(60,155,115,0.48)' }, lineA: { position: 'absolute', width: 2, height: 35, right: 34, top: 18, backgroundColor: 'rgba(255,255,255,0.20)', transform: [{ rotate: '-48deg' }] }, lineB: { position: 'absolute', width: 2, height: 35, right: 34, top: 46, backgroundColor: 'rgba(255,255,255,0.20)', transform: [{ rotate: '48deg' }] }, scoreArc: { position: 'absolute', width: 68, height: 68, borderRadius: 34, left: 0, top: 11, borderWidth: 6, borderColor: 'rgba(255,255,255,0.25)', borderTopColor: '#B7A6FF', transform: [{ rotate: '-28deg' }], alignItems: 'center', justifyContent: 'center' }, scoreArcInner: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '28deg' }] }, dot: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: '#E9E2FF' }, eventBar: { position: 'absolute', width: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.35)' }, eventPulse: { position: 'absolute', width: 32, height: 32, borderRadius: 12, right: 1, top: 2, backgroundColor: '#FF8A78', alignItems: 'center', justifyContent: 'center' }, attendanceRing: { position: 'absolute', width: 54, height: 54, borderRadius: 27, left: 3, top: 12, borderWidth: 5, borderColor: 'rgba(255,255,255,0.32)', alignItems: 'center', justifyContent: 'center' }, attendanceLine: { position: 'absolute', width: 42, height: 3, left: 24, top: 63, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', transform: [{ rotate: '28deg' }] }, attendanceBadge: { position: 'absolute', width: 30, height: 30, borderRadius: 12, right: 0, bottom: 2, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' }, progressRing: { position: 'absolute', width: 44, height: 44, borderRadius: 22, right: 2, top: 0, borderWidth: 4, borderColor: 'rgba(255,255,255,0.24)', alignItems: 'center', justifyContent: 'center' }, progressBar: { position: 'absolute', width: 12, borderRadius: 6, bottom: 4, backgroundColor: 'rgba(255,255,255,0.32)' }, progressSpark: { position: 'absolute', width: 28, height: 28, borderRadius: 10, right: 0, bottom: 0, backgroundColor: '#FF8A78', alignItems: 'center', justifyContent: 'center' }, gridSpacer: { width: '100%', minHeight: 0, opacity: 0 },
});
