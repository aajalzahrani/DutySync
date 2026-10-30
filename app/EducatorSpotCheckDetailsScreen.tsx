import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { EducatorHubHero, SectionHeading, SpotCheckStatusPill } from './educatorHub/EducatorHubUI';
import { deleteEducatorSpotCheck, finalizeEducatorSpotCheck, loadEducatorSpotCheckDetails, loadTraineeEventDayStatus } from './educatorHub/educatorHubService';
import { matchTraineeEvent, TraineeEventBadge } from './educatorHub/TraineeEventBadge';
import { riyadhDateKey } from './events/eventDateRange';
import { formatSummativeClinicalPlacement } from './educatorHub/summativeClinicalPlacement';
import type { OrienteeHubRecord, SpotCheckDetails, TraineeEventItem } from './educatorHub/educatorHubTypes';

export default function EducatorSpotCheckDetailsScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckDetails);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession(); const focused = useIsFocused();
  const trainee = route?.params?.trainee as OrienteeHubRecord | undefined;
  const directoryId = String(route?.params?.directoryId || trainee?.directoryId || '').trim();
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorTraineeProfile', params: { user: session.viewerUser || session.currentUser || route?.params?.user || {}, directoryId } });
  const spotCheckId = String(route?.params?.spotCheckId || '').trim();
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview) || (session as any).isShowcaseActive === true;
  const [item, setItem] = useState<SpotCheckDetails | null>(null); const [activeEvent, setActiveEvent] = useState<TraineeEventItem | null>(trainee?.activeEvent || null); const [canFinalize, setCanFinalize] = useState(false); const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(!blocked && !!directoryId && !!spotCheckId); const [finalizing, setFinalizing] = useState(false); const [deleting, setDeleting] = useState(false); const [deleteReason, setDeleteReason] = useState(''); const [deleteReasonError, setDeleteReasonError] = useState(''); const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (blocked || !directoryId || !spotCheckId) return;
    setLoading(true);
    try { const [result, eventStatus] = await Promise.all([loadEducatorSpotCheckDetails(directoryId, spotCheckId), loadTraineeEventDayStatus(riyadhDateKey())]); setItem(result.item); setActiveEvent(matchTraineeEvent(eventStatus?.items, { directoryId, orienteeId: trainee?.orienteeId })); setCanFinalize(result.canFinalize === true); setCanDelete(result.canDelete === true); setError(''); }
    catch (loadError: any) { console.log('Spot Check details load error:', loadError); setError('Could not load this Spot Check. Please try again.'); }
    finally { setLoading(false); }
  }, [blocked, directoryId, spotCheckId]);
  React.useEffect(() => { if (focused) void load(); }, [focused, load]);

  async function finalize() {
    if (!canFinalize || finalizing) return;
    setFinalizing(true); setError('');
    try { await finalizeEducatorSpotCheck(directoryId, spotCheckId); await load(); }
    catch (finalizeError: any) { console.log('Spot Check final approval error:', finalizeError); setError('Could not complete final approval. Please try again.'); }
    finally { setFinalizing(false); }
  }


  async function performDelete() {
    if (!canDelete || deleting) return;
    const reason = deleteReason.trim();
    if (reason.length < 10) { setDeleteReasonError('Enter at least 10 characters.'); return; }
    setDeleting(true); setDeleteReasonError(''); setError('');
    try {
      await deleteEducatorSpotCheck(directoryId, spotCheckId, reason);
      setItem(null);
      goBackOrFallback(navigation, { name: 'EducatorTraineeProfile', params: { user: session.viewerUser || session.currentUser || route?.params?.user || {}, directoryId } });
    } catch (deleteError: any) {
      console.log('Spot Check delete error:', deleteError); setError('Could not delete this Spot Check. Please try again.');
    } finally { setDeleting(false); }
  }

  function confirmDelete() {
    if (!canDelete || deleting) return;
    const reason = deleteReason.trim();
    if (reason.length < 10) { setDeleteReasonError('Enter at least 10 characters.'); return; }
    Alert.alert(
      'Delete Spot Check?',
      'This removes the Spot Check from active history and linked preceptor views.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void performDelete() },
      ],
    );
  }

  const placement = item ? formatSummativeClinicalPlacement({ fallbackUnit: item.unit, fallbackSection: item.section, fallbackCategory: item.category }) : '';
  return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 48 }]} showsVerticalScrollIndicator={false}><View style={s.shell}>
    <EducatorHubHero eyebrow="CLINICAL SPOT CHECK" title={trainee?.displayName || 'Spot Check'} subtitle={item ? `${item.dateKey}${item.shift ? ` · ${item.shift}` : ''} · ${placement}` : 'Clinical feedback'} onBack={() => goBackOrFallback(navigation, { name: 'EducatorTraineeProfile', params: { user: session.viewerUser || session.currentUser || route?.params?.user || {}, directoryId } })} />
    {activeEvent ? <View style={s.eventRow}><TraineeEventBadge event={activeEvent} /></View> : null}
    {blocked ? <EmptyBox title="Not available" /> : loading && !item ? <View style={s.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading submitted Spot Check...</Text></View> : error && !item ? <EmptyBox title="Could not load Spot Check" subtitle={error} /> : !item ? <EmptyBox title="Spot Check unavailable" subtitle="This submitted record could not be resolved." /> : <>
      {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}
      <PremiumCard style={s.summaryCard}><View style={s.summaryTop}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.eyebrow}>SPOT CHECK</Text><Text style={s.title}>Clinical Spot Check</Text><Text style={s.meta}>Submitted {formatSubmitted(item.submittedAtMs)}</Text></View><SpotCheckStatusPill status={item.status} legacyDecision={item.decision} /></View>
        <Info label="Date" value={item.dateKey} /><Info label="Shift" value={item.shift || 'Not entered'} /><Info label="Clinical Placement" value={placement} /><Info label="Preceptor" value={item.preceptorName ? `${item.preceptorName}${item.preceptorEmployeeId ? ` · ${item.preceptorEmployeeId}` : ''}` : item.preceptorEmail || 'Not selected'} /><Info label="Level" value={item.level ? item.level.replace(/^./, (value) => value.toUpperCase()) : 'Not recorded'} /><Info label="Months in Training" value={String(item.totalMonths || 0)} /><Info label="Educator" value={item.educatorName || item.educatorEmail || 'Recorded educator'} last />
      </PremiumCard>
      <SectionHeading title="Comments & follow-up" subtitle="Clinical feedback" icon="chatbox-ellipses-outline" />
      <ReadOnlyNote label="Assignment & Notes" value={item.educatorComments} prominent />
      <ReadOnlyNote label="Preceptor Recommendations" value={item.preceptorRecommendations} />
      <ReadOnlyNote label="Orientee Recommendations" value={item.precepteeReflectionStatus} />
      <SectionHeading title="Orientee response" subtitle={item.status === 'pending_trainee_review' ? 'Waiting for orientee acknowledgement' : 'Acknowledgement recorded'} icon="person-outline" />
      <ReadOnlyNote label="Orientee comment" value={item.traineeComment} prominent={!!item.traineeComment} />
      {item.traineeAcknowledgedAtMs > 0 && <PremiumCard style={s.ackCard}><View style={s.ackIcon}><Ionicons name="checkmark" size={18} color={appearance.color("#2B7655", 'success')} /></View><View style={{ flex: 1 }}><Text style={s.ackTitle}>Acknowledged by orientee</Text><Text style={s.ackText}>{formatSubmitted(item.traineeAcknowledgedAtMs)}</Text></View></PremiumCard>}
      {canFinalize && !viewAsPreview && <PremiumCard style={s.finalCard}><View style={s.finalHead}><View style={s.finalIcon}><Ionicons name="shield-checkmark-outline" size={22} color={appearance.color("#2B7655", 'success')} /></View><View style={{ flex: 1 }}><Text style={s.eyebrow}>FINAL APPROVAL</Text><Text style={s.finalTitle}>Orientee response is ready</Text><Text style={s.finalCopy}>Approve the completed Spot Check.</Text></View></View><TouchableOpacity style={[s.finalButton, finalizing && s.finalButtonOff]} disabled={finalizing} onPress={() => void finalize()} activeOpacity={0.86}>{finalizing ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={s.finalButtonText}>Give Final Approval</Text><Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" /></>}</TouchableOpacity></PremiumCard>}
      {item.status === 'finalized' && <PremiumCard style={s.approvedCard}><Ionicons name="shield-checkmark" size={22} color={appearance.color("#2B7655", 'success')} /><View style={{ flex: 1 }}><Text style={s.approvedTitle}>Final approval complete</Text><Text style={s.approvedText}>{item.finalizedByName ? `Approved by ${item.finalizedByName}` : 'Spot Check finalized'}{item.finalizedAtMs ? ` · ${formatSubmitted(item.finalizedAtMs)}` : ''}</Text></View></PremiumCard>}
      {canDelete && !viewAsPreview && <PremiumCard style={s.deleteCard}>
        <View style={s.deleteHead}><View style={s.deleteIcon}><Ionicons name="trash-outline" size={20} color={appearance.color("#A8433B", 'danger')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.deleteEyebrow}>SPOT CHECK</Text><Text style={s.deleteTitle}>Delete Spot Check</Text><Text style={s.deleteCopy}>Enter a reason before deleting this Spot Check.</Text></View></View>
        <TextInput value={deleteReason} onChangeText={(value) => { setDeleteReason(value); if (value.trim().length >= 10) setDeleteReasonError(''); }} placeholder="Reason for deletion" placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')} multiline maxLength={4000} textAlignVertical="top" style={[s.deleteReasonInput, !!deleteReasonError && s.deleteReasonInputError]} editable={!deleting} />
        <View style={s.deleteReasonMeta}>{deleteReasonError ? <Text style={s.deleteReasonError}>{deleteReasonError}</Text> : <Text style={s.deleteReasonHint}>Minimum 10 characters</Text>}<Text style={s.deleteReasonCount}>{deleteReason.length}/4000</Text></View>
        <TouchableOpacity style={[s.deleteButton, deleting && s.deleteButtonOff]} disabled={deleting} onPress={confirmDelete} activeOpacity={0.86}>{deleting ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={s.deleteButtonText}>Delete Spot Check</Text><Ionicons name="trash-outline" size={18} color="#FFFFFF" /></>}</TouchableOpacity>
      </PremiumCard>}
    </>}
  </View></ScrollView></SafeAreaView>;
}

function Info({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckDetails);
  const s = appearance.styles; return <View style={[s.info, !last && s.divider]}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue}>{value}</Text></View>; }
function ReadOnlyNote({ label, value, prominent }: { label: string; value: string; prominent?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckDetails);
  const s = appearance.styles; return <PremiumCard style={prominent ? { ...s.noteCard, ...s.noteCardProminent } : s.noteCard}><Text style={s.noteLabel}>{label}</Text><Text style={value ? s.noteValue : s.noteEmpty}>{value || 'No entry'}</Text></PremiumCard>; }
function formatSubmitted(value: number) { if (!value) return 'time unavailable'; return new Date(value).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
const baseReviewedStyles = StyleSheet.create({
  eventRow:{marginTop:-2,marginBottom:10,paddingHorizontal:2},scroll:{paddingHorizontal:16,paddingTop:8},shell:{width:'100%',maxWidth:900,alignSelf:'center'},loading:{minHeight:150,alignItems:'center',justifyContent:'center',gap:10},loadingText:{color:colors.mutedText,fontSize:12.5,fontWeight:'700'},error:{minHeight:44,borderRadius:15,backgroundColor:'#FFF0EE',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:11,marginBottom:10},errorText:{flex:1,color:'#A8433B',fontSize:11.5,fontWeight:'800'},summaryCard:{marginBottom:16},summaryTop:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10,marginBottom:9},eyebrow:{color:'#6651C7',fontSize:10,fontWeight:'900',letterSpacing:1},title:{color:colors.text,fontSize:20,fontWeight:'900',marginTop:3},meta:{color:colors.mutedText,fontSize:11.5,fontWeight:'700',marginTop:3},info:{minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingVertical:8},divider:{borderBottomWidth:1,borderBottomColor:'#F0ECE7'},infoLabel:{color:colors.mutedText,fontSize:11.5,fontWeight:'800'},infoValue:{color:colors.text,fontSize:12,fontWeight:'900',textAlign:'right',maxWidth:'64%'},noteCard:{marginBottom:14},noteCardProminent:{borderColor:'#DDD6FF',backgroundColor:'#FFFEFF'},noteLabel:{color:colors.text,fontSize:13.5,fontWeight:'900'},noteValue:{color:colors.text,fontSize:13,lineHeight:19,fontWeight:'700',marginTop:7},noteEmpty:{color:colors.mutedText,fontSize:12,fontStyle:'italic',fontWeight:'700',marginTop:7},ackCard:{marginBottom:14,flexDirection:'row',alignItems:'center',gap:10},ackIcon:{width:40,height:40,borderRadius:14,backgroundColor:'#EEF8F1',alignItems:'center',justifyContent:'center'},ackTitle:{color:colors.text,fontSize:13,fontWeight:'900'},ackText:{color:colors.mutedText,fontSize:11,fontWeight:'700',marginTop:2},finalCard:{marginTop:4,marginBottom:14,borderColor:'#CFE8D8',backgroundColor:'#FBFFFC'},finalHead:{flexDirection:'row',gap:11,alignItems:'flex-start'},finalIcon:{width:45,height:45,borderRadius:16,backgroundColor:'#EEF8F1',alignItems:'center',justifyContent:'center'},finalTitle:{color:colors.text,fontSize:16,fontWeight:'900',marginTop:2},finalCopy:{color:colors.mutedText,fontSize:11.5,lineHeight:16,fontWeight:'700',marginTop:4},finalButton:{minHeight:54,borderRadius:18,backgroundColor:colors.navy,marginTop:14,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},finalButtonOff:{opacity:.55},finalButtonText:{color:'#FFFFFF',fontSize:12.5,fontWeight:'900'},deleteCard:{marginTop:4,marginBottom:14,borderColor:'#F0CEC9',backgroundColor:'#FFF9F8'},deleteHead:{flexDirection:'row',alignItems:'flex-start',gap:10},deleteIcon:{width:42,height:42,borderRadius:14,backgroundColor:'#FFF0EE',alignItems:'center',justifyContent:'center'},deleteEyebrow:{color:'#A8433B',fontSize:9,fontWeight:'900',letterSpacing:.9},deleteTitle:{color:colors.text,fontSize:15.5,fontWeight:'900',marginTop:2},deleteCopy:{color:colors.mutedText,fontSize:10.8,lineHeight:15,fontWeight:'700',marginTop:4},deleteReasonInput:{minHeight:96,borderRadius:16,borderWidth:1,borderColor:'#E2D7D3',backgroundColor:'#FFFFFF',color:colors.text,fontSize:12.5,lineHeight:18,fontWeight:'700',padding:12,marginTop:12},deleteReasonInputError:{borderColor:'#D88C84',backgroundColor:'#FFF8F7'},deleteReasonMeta:{minHeight:24,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,marginTop:4},deleteReasonError:{flex:1,color:'#A8433B',fontSize:10.5,fontWeight:'800'},deleteReasonHint:{flex:1,color:colors.mutedText,fontSize:10,fontWeight:'700'},deleteReasonCount:{color:colors.mutedText,fontSize:10,fontWeight:'800'},deleteButton:{minHeight:52,borderRadius:17,backgroundColor:'#A8433B',marginTop:8,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},deleteButtonOff:{opacity:.55},deleteButtonText:{color:'#FFFFFF',fontSize:12.5,fontWeight:'900'},approvedCard:{marginTop:2,marginBottom:14,backgroundColor:'#F6FCF8',borderColor:'#CFE8D8',flexDirection:'row',alignItems:'center',gap:10},approvedTitle:{color:'#215D43',fontSize:13.5,fontWeight:'900'},approvedText:{color:'#4E7562',fontSize:11,lineHeight:15,fontWeight:'700',marginTop:2}
});
