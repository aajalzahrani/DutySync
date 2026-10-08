import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { loadDailyClinicalProgressHome } from '../educatorHub/educatorHubService';
import type { DailyClinicalHomeData } from './dailyClinicalProgressTypes';

function statusCopy(data: DailyClinicalHomeData) {
  const record = data.record;
  if (!record) return data.context?.eligible ? { label: 'READY', detail: 'Start today’s statistics and evaluation' } : null;
  if (record.status === 'draft') return { label: 'IN PROGRESS', detail: 'Continue today’s entry' };
  if (record.status === 'returned_to_trainee') return { label: 'ACTION NEEDED', detail: record.educatorReturnReason ? 'Educator returned this for an update' : 'Preceptor returned this for an update' };
  if (record.status === 'pending_trainer') return { label: 'WITH PRECEPTOR', detail: 'Waiting for preceptor review' };
  if (record.status === 'returned_to_trainer') return { label: 'WITH PRECEPTOR', detail: 'Educator requested preceptor review' };
  if (record.status === 'pending_educator') return { label: 'WITH EDUCATOR', detail: record.requiresTrainer ? 'Preceptor approved · final review pending' : 'Submitted · final review pending' };
  if (record.status === 'finalized') return { label: 'COMPLETED', detail: 'Educator verified' };
  return { label: 'ACTIVE', detail: 'Open today’s entry' };
}

function journeyState(data: DailyClinicalHomeData) {
  const record = data.record;
  const requiresTrainer = record?.requiresTrainer ?? data.context?.requiresTrainer ?? true;
  const labels = requiresTrainer ? ['You', 'Preceptor', 'Educator', 'Complete'] : ['You', 'Educator', 'Complete'];
  const status = record?.status || 'draft';
  const completed = status === 'finalized' ? labels.length
    : status === 'pending_educator' ? (requiresTrainer ? 2 : 1)
      : ['pending_trainer', 'returned_to_trainer'].includes(status) ? 1 : 0;
  return { labels, completed };
}

export default function DailyClinicalProgressHomeCard({ cacheIdentity, onPress }: { cacheIdentity: string; onPress: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  const [data, setData] = useState<DailyClinicalHomeData | null>(null);
  useEffect(() => {
    if (!String(cacheIdentity || '').trim()) return;
    let active = true;
    void loadDailyClinicalProgressHome().then((value) => { if (active) setData(value || null); }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [cacheIdentity]);

  const presentation = useMemo(() => data ? statusCopy(data) : null, [data]);
  const journey = useMemo(() => data ? journeyState(data) : { labels: [], completed: 0 }, [data]);
  if (!data || !presentation) return null;

  const record = data.record;
  const context = data.context;
  const placement = record?.trackLabel || context?.trackLabel || context?.areaLabel || (record?.area === 'ambulatory' ? 'Ambulatory' : record?.area?.toUpperCase()) || 'Clinical';
  const requiresTrainer = record?.requiresTrainer ?? context?.requiresTrainer ?? true;
  const trainer = record?.trainerName || context?.trainerName || '';
  const routeText = requiresTrainer ? (trainer ? `Review · ${trainer}` : 'Preceptor review') : 'Educator review';

  return (
    <TouchableOpacity testID="daily-clinical-progress-home-card" onPress={onPress} activeOpacity={0.9} style={s.shell} accessibilityRole="button" accessibilityLabel={`Daily Statistics and Evaluation. ${presentation.detail}.`}>
      <LinearGradient colors={['#102D46', '#174D62', '#17314F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.card, compact && s.cardCompact]}>
        <View style={s.orbA} /><View style={s.orbB} />
        <View style={s.topRow}>
          <View style={s.icon}><Ionicons name="pulse-outline" size={20} color="#FFFFFF" /></View>
          <View style={s.status}><View style={s.statusDot} /><Text style={s.statusText}>{presentation.label}</Text></View>
        </View>
        <Text style={s.kicker}>TODAY'S CLINICAL RECORD</Text>
        <Text style={[s.title, compact && s.titleCompact]}>Daily Statistics and Evaluation</Text>
        <Text style={s.detail}>{presentation.detail}</Text>
        <View style={s.metaRow}>
          <View style={[s.metaPill, compact && s.metaPillCompact]}><Ionicons name="medical-outline" size={13} color="#D9F1F2" /><Text style={s.metaText}>{placement}</Text></View>
          <View style={[s.metaPill, compact && s.metaPillCompact]}><Ionicons name={requiresTrainer ? 'person-outline' : 'school-outline'} size={13} color="#D9F1F2" /><Text numberOfLines={1} style={s.metaText}>{routeText}</Text></View>
        </View>
        <View style={[s.rail, compact && s.railCompact]}>
          {journey.labels.map((label, index) => (
            <React.Fragment key={label}>
              {index > 0 && !compact && <View style={[s.railLine, index <= journey.completed && s.railLineOn]} />}
              <View style={[s.railStep, compact && s.railStepCompact]}><View style={[s.railDot, index < journey.completed && s.railDotOn]}>{index < journey.completed ? <Ionicons name="checkmark" size={10} color="#0E4352" /> : null}</View><Text style={[s.railLabel, compact && s.railLabelCompact]}>{label}</Text></View>
            </React.Fragment>
          ))}
        </View>
        <View style={s.action}><Text style={s.actionText}>{record ? 'Open' : 'Start today'}</Text><Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  shell:{marginBottom:12},
  cardCompact:{minHeight:0,padding:14},titleCompact:{maxWidth:'100%'},metaPillCompact:{maxWidth:'100%',flexShrink:1},railCompact:{flexWrap:'wrap',gap:8},railStepCompact:{width:'47%',flexDirection:'row',gap:6,justifyContent:'flex-start'},railLabelCompact:{flexShrink:1,marginTop:0,fontSize:11,lineHeight:15},
  card:{minHeight:238,borderRadius:28,padding:16,overflow:'hidden',borderWidth:1,borderColor:'rgba(255,255,255,0.08)'},orbA:{position:'absolute',width:190,height:190,borderRadius:95,right:-62,top:-88,backgroundColor:'rgba(91,196,190,0.13)'},orbB:{position:'absolute',width:130,height:130,borderRadius:65,left:-54,bottom:-78,backgroundColor:'rgba(255,156,125,0.08)'},topRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},icon:{width:43,height:43,borderRadius:15,backgroundColor:'rgba(255,255,255,0.11)',alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'rgba(255,255,255,0.1)'},status:{minHeight:29,borderRadius:999,paddingHorizontal:10,backgroundColor:'rgba(255,255,255,0.10)',flexDirection:'row',alignItems:'center',gap:6},statusDot:{width:6,height:6,borderRadius:3,backgroundColor:'#8CE1C2'},statusText:{color:'#FFFFFF',fontSize:9.5,fontWeight:'900',letterSpacing:.65},kicker:{marginTop:13,color:'#A8D8DE',fontSize:9.5,fontWeight:'900',letterSpacing:.9},title:{color:'#FFFFFF',fontSize:19.5,lineHeight:24,fontWeight:'900',marginTop:3,maxWidth:'86%'},detail:{color:'rgba(255,255,255,0.68)',fontSize:11,lineHeight:16,fontWeight:'700',marginTop:3},metaRow:{flexDirection:'row',gap:7,marginTop:10,flexWrap:'wrap'},metaPill:{maxWidth:'72%',minHeight:28,borderRadius:999,paddingHorizontal:9,backgroundColor:'rgba(255,255,255,0.075)',flexDirection:'row',alignItems:'center',gap:5},metaText:{color:'#D9F1F2',fontSize:10,fontWeight:'800'},rail:{flexDirection:'row',alignItems:'flex-start',marginTop:13},railStep:{width:50,alignItems:'center'},railDot:{width:18,height:18,borderRadius:9,borderWidth:1,borderColor:'rgba(255,255,255,0.24)',alignItems:'center',justifyContent:'center',backgroundColor:'rgba(255,255,255,0.06)'},railDotOn:{backgroundColor:'#A4E5D3',borderColor:'#A4E5D3'},railLine:{flex:1,height:2,marginTop:8,backgroundColor:'rgba(255,255,255,0.12)'},railLineOn:{backgroundColor:'rgba(164,229,211,0.75)'},railLabel:{color:'rgba(255,255,255,0.62)',fontSize:9,fontWeight:'800',marginTop:3},action:{marginTop:10,alignSelf:'flex-end',flexDirection:'row',alignItems:'center',gap:5},actionText:{color:'#FFFFFF',fontSize:10.5,fontWeight:'900'},
});
