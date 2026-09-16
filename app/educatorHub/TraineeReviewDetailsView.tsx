import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import { EmptyBox, PremiumCard, ui } from '../DutySyncUI';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from '../navigation/navigationBackPolicy';
import { formatSummativeClinicalPlacement } from './summativeClinicalPlacement';
import { RatingReadout, SummativeStatusPill } from './SummativeUI';
import { SUMMATIVE_TEMPLATE_V1 } from './summativeTemplateV1';
import { loadTraineeReviewDetails, markTraineeReviewViewed } from './educatorHubService';
import { SpotCheckStatusPill } from './EducatorHubUI';
import { useAppSession } from '../session/AppSessionContext';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import type { TraineeReviewDetailsItem, TraineeReviewSpotContent, TraineeReviewSummativeContent } from './educatorHubTypes';
import { TraineeEventBadge } from './TraineeEventBadge';

export default function TraineeReviewDetailsView({ navigation, route }: any) {
  const session = useAppSession(); const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const focused = useIsFocused(); const trainerReviewId = String(route?.params?.trainerReviewId || '').trim();
  const [item, setItem] = useState<TraineeReviewDetailsItem | null>(null); const [loading, setLoading] = useState(!!trainerReviewId); const [error, setError] = useState(''); const markingRef = useRef('');
  const load = useCallback(async () => {
    if (!trainerReviewId) return;
    setLoading(true);
    try {
      const result = await loadTraineeReviewDetails(trainerReviewId); const value = result?.item || null; setItem(value); setError('');
      if (!viewAsPreview && value && Number(value.viewedAtMs || 0) <= 0 && markingRef.current !== trainerReviewId) {
        markingRef.current = trainerReviewId;
        void markTraineeReviewViewed(trainerReviewId).then((marked) => setItem((current) => current?.id === trainerReviewId ? { ...current, viewedAtMs: marked.viewedAtMs } : current)).catch((viewError) => console.log('Trainee Review first-view marker error:', viewError));
      }
    } catch (loadError: any) { console.log('Trainee Review details load error:', loadError); setError(loadError?.message || 'Could not load this trainee review.'); }
    finally { setLoading(false); }
  }, [trainerReviewId, viewAsPreview]);
  useEffect(() => { if (focused) void load(); }, [focused, load]);

  return <SafeAreaView style={ui.screen} edges={['top','bottom']}><ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}><View style={s.shell}>
    <LinearGradient colors={['#071C38','#123A59','#172A51']} style={s.hero}><View style={s.orbA}/><View style={s.heroTop}><TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity><View style={s.readOnlyPill}><Ionicons name="eye-outline" size={13} color="#FFFFFF"/><Text style={s.readOnlyText}>{viewAsPreview ? 'VIEW AS · READ ONLY' : 'TRAINER · READ ONLY'}</Text></View></View><Text style={s.kicker}>TRAINEE REVIEWS</Text><Text style={s.title}>{item?.traineeName || 'Clinical Review'}</Text>{item?.activeEvent ? <TraineeEventBadge event={item.activeEvent} /> : null}<Text style={s.subtitle}>{item ? `${item.reviewType === 'summative' ? 'Summative Evaluation' : 'Clinical Spot Check'} · ${formatDate(item.dateKey)}` : 'Loading clinical review'}</Text></LinearGradient>
    {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color="#B4483E"/><Text style={s.errorText}>{error}</Text></View>}
    {loading && !item ? <View style={s.loading}><ActivityIndicator color={colors.purple}/><Text style={s.loadingText}>Loading review...</Text></View> : !item ? <EmptyBox title="Review unavailable" subtitle="This review is unavailable."/> : <>
      {item.content.reviewType === 'spot_check' ? <SpotContent content={item.content as TraineeReviewSpotContent}/> : <SummativeContent content={item.content as TraineeReviewSummativeContent}/>} 
    </>}
  </View></ScrollView></SafeAreaView>;
}

function SpotContent({ content }: { content: TraineeReviewSpotContent }) {
  const placement = formatSummativeClinicalPlacement({ fallbackUnit: content.unit, fallbackSection: content.section, fallbackCategory: content.category });
  return <><PremiumCard style={s.contextCard}><View style={s.cardTop}><View style={{flex:1,minWidth:0}}><Text style={s.cardKicker}>CLINICAL SPOT CHECK</Text><Text style={s.cardTitle}>{formatDate(content.dateKey)}</Text><Text style={s.cardMeta}>{[content.shift,placement].filter(Boolean).join(' · ')}</Text></View><SpotCheckStatusPill status={content.status}/></View><Fact label="Educator" value={content.educatorName || 'Recorded educator'}/><Fact label="Preceptor" value={content.preceptorName || 'Recorded trainer'}/><Fact label="Level" value={content.level ? content.level.replace(/^./, (value) => value.toUpperCase()) : 'Not recorded'}/><Fact label="Months in Training" value={String(content.totalMonths || 0)} last/></PremiumCard><ReadOnlyNote label="Assignment & Notes" value={content.educatorComments} prominent/><ReadOnlyNote label="Preceptor Recommendations" value={content.preceptorRecommendations}/><ReadOnlyNote label="Preceptee Recommendations" value={content.precepteeRecommendations}/><ReadOnlyNote label="Trainee comment" value={content.traineeComment} prominent={!!content.traineeComment}/></>;
}

function SummativeContent({ content }: { content: TraineeReviewSummativeContent }) {
  const placement = formatSummativeClinicalPlacement({ fallbackUnit: content.unit, fallbackSection: content.section, fallbackCategory: content.category });
  return <><PremiumCard style={s.contextCard}><View style={s.cardTop}><View style={{flex:1,minWidth:0}}><Text style={s.cardKicker}>SUMMATIVE EVALUATION</Text><Text style={s.cardTitle}>{formatDate(content.dateKey)}</Text><Text style={s.cardMeta}>{[content.level,content.shift,placement].filter(Boolean).join(' · ')}</Text></View><SummativeStatusPill status={content.status as any}/></View><Fact label="Evaluator" value={content.evaluatorName || 'Recorded evaluator'}/><Fact label="Preceptor" value={content.preceptorName || 'Recorded trainer'}/><Fact label="Level" value={content.level ? content.level.replace(/^./, (value) => value.toUpperCase()) : 'Not recorded'}/><Fact label="Months in Training" value={String(content.totalMonths || 0)} last/></PremiumCard>
    {SUMMATIVE_TEMPLATE_V1.map((section) => <PremiumCard key={section.id}><Text style={s.sectionTitle}>{section.label}</Text>{section.criteria.map((criterion) => <View key={criterion.id} style={s.criterion}><View style={s.criterionTop}><Text style={s.criterionLabel}>{criterion.label}</Text><RatingReadout rating={content.responses?.[criterion.id] as any}/></View>{content.criterionComments?.[criterion.id] ? <Text style={s.criterionComment}>{content.criterionComments[criterion.id]}</Text> : null}</View>)}</PremiumCard>)}
    <ReadOnlyNote label="Assignment & Notes" value={content.educatorNoteAssignment}/><ReadOnlyNote label="Preceptor Recommendations" value={content.preceptorRecommendations}/><ReadOnlyNote label="Preceptee Recommendations" value={content.precepteeRecommendations}/><ReadOnlyNote label="Trainee reflection" value={content.traineeReflection} prominent={!!content.traineeReflection}/>
  </>;
}

function Fact({label,value,last}:{label:string;value:string;last?:boolean}) { return <View style={[s.fact,!last&&s.factDivider]}><Text style={s.factLabel}>{label}</Text><Text style={s.factValue}>{value}</Text></View>; }
function ReadOnlyNote({label,value,prominent}:{label:string;value:string;prominent?:boolean}) { return <PremiumCard style={prominent ? { ...s.note, ...s.noteProminent } : s.note}><Text style={s.noteLabel}>{label}</Text><Text style={value?s.noteValue:s.noteEmpty}>{value||'No entry'}</Text></PremiumCard>; }
function formatDate(value:string){const date=new Date(`${value}T12:00:00Z`);return Number.isNaN(date.getTime())?value:date.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});}

const s=StyleSheet.create({
  scroll:{paddingHorizontal:16,paddingTop:8,paddingBottom:48},shell:{width:'100%',maxWidth:840,alignSelf:'center'},hero:{minHeight:190,borderRadius:30,padding:17,overflow:'hidden',marginBottom:12},orbA:{position:'absolute',width:210,height:210,borderRadius:105,right:-72,top:-100,backgroundColor:'rgba(136,188,222,0.13)'},heroTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{width:44,height:44,borderRadius:16,backgroundColor:'rgba(255,255,255,0.10)',alignItems:'center',justifyContent:'center'},readOnlyPill:{minHeight:30,borderRadius:999,backgroundColor:'rgba(255,255,255,0.10)',paddingHorizontal:9,flexDirection:'row',alignItems:'center',gap:4},readOnlyText:{color:'#FFFFFF',fontSize:8.2,fontWeight:'900',letterSpacing:.5},kicker:{color:'#B9D0ED',fontSize:9.5,fontWeight:'900',letterSpacing:1,marginTop:13},title:{color:'#FFFFFF',fontSize:24,lineHeight:29,fontWeight:'900',marginTop:3},subtitle:{color:'rgba(255,255,255,0.67)',fontSize:11.5,lineHeight:16,fontWeight:'800',marginTop:4},error:{minHeight:46,borderRadius:16,backgroundColor:'#FFF0EE',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,marginBottom:11},errorText:{flex:1,color:'#A8433B',fontSize:12,fontWeight:'800'},loading:{minHeight:180,alignItems:'center',justifyContent:'center',gap:9},loadingText:{color:colors.mutedText,fontSize:12,fontWeight:'700'},guardrail:{minHeight:82,borderRadius:21,backgroundColor:'#F6FBF8',borderWidth:1,borderColor:'#D9EBE0',padding:12,flexDirection:'row',alignItems:'flex-start',gap:10,marginBottom:11},guardrailIcon:{width:40,height:40,borderRadius:14,backgroundColor:'#E9F5ED',alignItems:'center',justifyContent:'center'},guardrailTitle:{color:'#244F3D',fontSize:13,fontWeight:'900'},guardrailText:{color:'#577467',fontSize:10.8,lineHeight:16,fontWeight:'700',marginTop:3},contextCard:{marginBottom:10},cardTop:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10,marginBottom:8},cardKicker:{color:'#6651C7',fontSize:9,fontWeight:'900',letterSpacing:.8},cardTitle:{color:colors.text,fontSize:17,fontWeight:'900',marginTop:2},cardMeta:{color:colors.mutedText,fontSize:11,lineHeight:15,fontWeight:'700',marginTop:3},fact:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingVertical:7},factDivider:{borderBottomWidth:1,borderBottomColor:'#F0ECE7'},factLabel:{color:colors.mutedText,fontSize:10.5,fontWeight:'800'},factValue:{color:colors.text,fontSize:11.5,fontWeight:'900',textAlign:'right',maxWidth:'65%'},note:{marginBottom:9},noteProminent:{borderColor:'#DDD6FF',backgroundColor:'#FFFEFF'},noteLabel:{color:colors.text,fontSize:12.5,fontWeight:'900'},noteValue:{color:colors.text,fontSize:12.3,lineHeight:18,fontWeight:'700',marginTop:7},noteEmpty:{color:colors.mutedText,fontSize:11,fontStyle:'italic',fontWeight:'700',marginTop:7},sectionTitle:{color:colors.text,fontSize:15,fontWeight:'900',marginBottom:3},criterion:{borderTopWidth:1,borderTopColor:'#EEEAE4',paddingVertical:9},criterionTop:{minHeight:34,flexDirection:'row',alignItems:'center',gap:8},criterionLabel:{flex:1,minWidth:0,color:colors.text,fontSize:11.2,lineHeight:15,fontWeight:'800'},criterionComment:{color:colors.mutedText,fontSize:10.5,lineHeight:15,fontWeight:'700',marginTop:5},windowCard:{marginTop:2,marginBottom:10,flexDirection:'row',alignItems:'center',gap:10,backgroundColor:'#F8F6FF',borderColor:'#E2DCFA'},windowTitle:{color:'#51458D',fontSize:12.5,fontWeight:'900'},windowText:{color:'#6C6590',fontSize:10.5,lineHeight:15,fontWeight:'700',marginTop:2}
});
