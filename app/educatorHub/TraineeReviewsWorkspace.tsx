import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import { EmptyBox, ui } from '../DutySyncUI';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from '../navigation/navigationBackPolicy';
import { useAppSession } from '../session/AppSessionContext';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import { loadTraineeReviews } from './educatorHubService';
import type { TraineeReviewListItem } from './educatorHubTypes';
import { TraineeEventBadge } from './TraineeEventBadge';

export default function TraineeReviewsWorkspace({ navigation, route }: any) {
  const session = useAppSession(); const focused = useIsFocused();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const cacheIdentity = String(session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '');
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview) || session.isShowcaseActive;
  const [items, setItems] = useState<TraineeReviewListItem[]>([]); const [loading, setLoading] = useState(!blocked); const [refreshing, setRefreshing] = useState(false); const [error, setError] = useState('');

  const load = useCallback(async (refresh = false) => {
    if (blocked) return;
    refresh ? setRefreshing(true) : setLoading(true);
    try { const result = await loadTraineeReviews(cacheIdentity); setItems(Array.isArray(result?.items) ? result.items : []); setError(''); }
    catch (loadError: any) { console.log('Trainee Reviews load error:', loadError); setError(loadError?.message || 'Could not load trainee reviews.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [blocked, cacheIdentity]);
  useEffect(() => { if (focused) void load(false); }, [focused, load]);

  const unread = useMemo(() => items.filter((item) => Number(item.viewedAtMs || 0) <= 0).length, [items]);
  const trainees = useMemo(() => new Set(items.map((item) => item.orienteeId || item.directoryId).filter(Boolean)).size, [items]);

  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title="Unavailable in preview" subtitle="This screen is unavailable in preview mode." /></View></SafeAreaView>;

  return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.purple} />}><View style={s.shell}>
    <LinearGradient colors={['#071C38', '#123A59', '#172A51']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.orbA} /><View style={s.orbB} />
      <View style={s.heroTop}><TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity><View style={s.readOnlyPill}><Ionicons name="eye-outline" size={13} color="#FFFFFF" /><Text style={s.readOnlyText}>{viewAsPreview ? 'VIEW AS · READ ONLY' : 'READ ONLY'}</Text></View></View>
      <Text style={s.kicker}>CLINICAL DEVELOPMENT</Text><Text style={s.title}>Trainee Reviews</Text><Text style={s.subtitle}>Spot Checks & Summative Evaluations for your trainees</Text>
      <View style={s.metrics}><Metric value={unread} label="NEW" accent /><View style={s.metricDivider} /><Metric value={items.length} label="REVIEWS" /><View style={s.metricDivider} /><Metric value={trainees} label="TRAINEES" /></View>
    </LinearGradient>

    {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color="#B4483E" /><Text style={s.errorText}>{error}</Text></View>}
    {loading && !items.length ? <View style={s.loading}><ActivityIndicator color={colors.purple} /><Text style={s.loadingText}>Loading trainee reviews...</Text></View> : items.length ? <View style={s.list}>{items.map((item) => <ReviewCard key={item.id} item={item} onPress={() => navigation.navigate('MyEvaluationDetails', { user, trainerReviewId: item.id })} />)}</View> : <EmptyBox title="No trainee reviews" subtitle="Spot Checks and Summative Evaluations will appear here." />}
  </View></ScrollView></SafeAreaView>;
}

function Metric({ value, label, accent }: { value: number; label: string; accent?: boolean }) { return <View style={s.metric}><Text style={[s.metricValue, accent && value > 0 && s.metricValueAccent]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>; }
function ReviewCard({ item, onPress }: { item: TraineeReviewListItem; onPress: () => void }) {
  const unread = Number(item.viewedAtMs || 0) <= 0; const summative = item.reviewType === 'summative';
  return <TouchableOpacity style={[s.item, unread && s.itemUnread]} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`${unread ? 'New ' : ''}${summative ? 'Summative Evaluation' : 'Spot Check'} for ${item.traineeName}`}>
    <View style={[s.itemIcon, summative ? s.itemIconSummative : s.itemIconSpot]}><Ionicons name={summative ? 'ribbon-outline' : 'chatbox-ellipses-outline'} size={21} color={summative ? '#6651C7' : '#B65B47'} /></View>
    <View style={s.itemBody}><View style={s.itemTitleRow}><Text style={s.itemName} numberOfLines={1}>{item.traineeName || 'Trainee'}</Text>{unread ? <View style={s.newPill}><Text style={s.newText}>NEW</Text></View> : <View style={s.viewedPill}><Ionicons name="eye-outline" size={11} color="#4E7562" /><Text style={s.viewedText}>VIEWED</Text></View>}</View><TraineeEventBadge event={item.activeEvent} compact /><Text style={s.itemType}>{summative ? 'Summative Evaluation' : 'Clinical Spot Check'} · {formatDate(item.dateKey)}</Text><Text style={s.itemMeta} numberOfLines={1}>{item.evaluatorName ? `Educator · ${item.evaluatorName}` : 'Clinical review'}</Text></View>
    <Ionicons name="chevron-forward" size={18} color={colors.mutedText} />
  </TouchableOpacity>;
}
function formatDate(value: string) { const date = new Date(`${value}T12:00:00Z`); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); }

const s = StyleSheet.create({
  scroll:{paddingHorizontal:16,paddingTop:8,paddingBottom:48},shell:{width:'100%',maxWidth:820,alignSelf:'center'},center:{flex:1,padding:18,justifyContent:'center'},
  hero:{minHeight:250,borderRadius:31,padding:18,overflow:'hidden',marginBottom:13,shadowColor:'#061B35',shadowOffset:{width:0,height:13},shadowOpacity:.15,shadowRadius:28,elevation:5},orbA:{position:'absolute',width:230,height:230,borderRadius:115,right:-78,top:-105,backgroundColor:'rgba(136,188,222,0.13)'},orbB:{position:'absolute',width:150,height:150,borderRadius:75,left:-55,bottom:-88,backgroundColor:'rgba(245,139,110,0.08)'},
  heroTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{width:44,height:44,borderRadius:16,backgroundColor:'rgba(255,255,255,0.10)',alignItems:'center',justifyContent:'center'},readOnlyPill:{minHeight:32,borderRadius:999,backgroundColor:'rgba(255,255,255,0.10)',paddingHorizontal:10,flexDirection:'row',alignItems:'center',gap:5,borderWidth:1,borderColor:'rgba(255,255,255,0.09)'},readOnlyText:{color:'#FFFFFF',fontSize:8.5,fontWeight:'900',letterSpacing:.65},kicker:{color:'#B9D0ED',fontSize:9.5,fontWeight:'900',letterSpacing:1.05,marginTop:14},title:{color:'#FFFFFF',fontSize:28,lineHeight:33,fontWeight:'900',marginTop:3},subtitle:{color:'rgba(255,255,255,0.68)',fontSize:12,lineHeight:17,fontWeight:'800',marginTop:4},
  metrics:{minHeight:67,borderRadius:20,backgroundColor:'rgba(255,255,255,0.075)',flexDirection:'row',alignItems:'stretch',marginTop:16},metric:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center'},metricDivider:{width:1,marginVertical:13,backgroundColor:'rgba(255,255,255,0.10)'},metricValue:{color:'#FFFFFF',fontSize:20,lineHeight:24,fontWeight:'900'},metricValueAccent:{color:'#FFB19F'},metricLabel:{color:'rgba(255,255,255,0.58)',fontSize:8.3,fontWeight:'900',letterSpacing:.45,marginTop:2},
  notice:{minHeight:84,borderRadius:22,backgroundColor:'#F6FBF8',borderWidth:1,borderColor:'#D9EBE0',padding:13,flexDirection:'row',alignItems:'flex-start',gap:10,marginBottom:13},noticeIcon:{width:42,height:42,borderRadius:15,backgroundColor:'#E9F5ED',alignItems:'center',justifyContent:'center'},noticeTitle:{color:'#244F3D',fontSize:13,fontWeight:'900'},noticeText:{color:'#577467',fontSize:10.8,lineHeight:16,fontWeight:'700',marginTop:3},error:{minHeight:46,borderRadius:16,backgroundColor:'#FFF0EE',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,marginBottom:12},errorText:{flex:1,color:'#A8433B',fontSize:12,fontWeight:'800'},loading:{minHeight:180,alignItems:'center',justifyContent:'center',gap:9},loadingText:{color:colors.mutedText,fontSize:12,fontWeight:'700'},list:{gap:9},
  item:{minHeight:108,borderRadius:23,backgroundColor:'#FFFDFC',borderWidth:1,borderColor:colors.lightBorder,padding:12,flexDirection:'row',alignItems:'center',gap:11},itemUnread:{borderColor:'#F1CFC6',backgroundColor:'#FFFCFA'},itemIcon:{width:48,height:48,borderRadius:18,alignItems:'center',justifyContent:'center'},itemIconSummative:{backgroundColor:'#F0EDFF'},itemIconSpot:{backgroundColor:'#FFF0EA'},itemBody:{flex:1,minWidth:0},itemTitleRow:{flexDirection:'row',alignItems:'center',gap:7},itemName:{flex:1,minWidth:0,color:colors.text,fontSize:14.5,lineHeight:18,fontWeight:'900'},newPill:{minHeight:23,borderRadius:999,backgroundColor:'#FFF0EA',paddingHorizontal:7,alignItems:'center',justifyContent:'center'},newText:{color:'#B65B47',fontSize:8,fontWeight:'900',letterSpacing:.5},viewedPill:{minHeight:23,borderRadius:999,backgroundColor:'#EEF8F1',paddingHorizontal:7,flexDirection:'row',alignItems:'center',gap:3},viewedText:{color:'#4E7562',fontSize:7.7,fontWeight:'900',letterSpacing:.35},itemType:{color:colors.text,fontSize:11.5,lineHeight:15,fontWeight:'800',marginTop:4},itemMeta:{color:colors.mutedText,fontSize:10,lineHeight:14,fontWeight:'700',marginTop:3},
});
