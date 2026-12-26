import React, {useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Alert,ScrollView,StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import {colors,shadow} from '../theme';
import {cloudFunctions} from '../firebaseConfig';
import {httpsCallable} from '../viewAs/guardedFunctions';
import {useAppSession} from '../session/AppSessionContext';
import {invalidateManpowerReleaseCache} from './manpowerRuntimeRelease';
import {createManpowerAsyncGuard} from './manpowerAsyncGuard';
import {usePremiumAppearance,usePremiumStyles} from '../appearance/PremiumAppearanceContext';
import type {PremiumAppearancePalette} from '../appearance/premiumAppearancePolicy';

type DayStatus = 'workday' | 'non_workday';
type ApprovedCalendar = {revision:number;days:Record<string,DayStatus>;manpowerDeliveryEnabled?:boolean};
const MAX_DAYS = 90;
function riyadhToday(): string {
  const date=new Date(Date.now()+3*60*60*1000); // Riyadh civil clock, fixed UTC+3.
  return date.toISOString().slice(0,10);
}
function plusDays(key:string,amount:number):string {
  const d=new Date(`${key}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+amount);
  return d.toISOString().slice(0,10);
}
function preparedDays(today:string,weekdays:readonly number[] = [0,1,2,3,4]) {
  const draft:Record<string,DayStatus> = {};
  for(let i=0;i<MAX_DAYS;i++) {
    const key=plusDays(today,i);
    const wd=new Date(key+'T00:00:00Z').getUTCDay();
    // A draft is only a proposal. The Owner must explicitly review and approve.
    draft[key]=weekdays.includes(wd)?'workday':'non_workday';
  }
  return draft;
}
export default function ManpowerCalendarCard({enabled}:{enabled:boolean}) {
  const {palette}=usePremiumAppearance();
  const s=usePremiumStyles(createStyles);
  const {isViewAsActive,isShowcaseActive}=useAppSession();
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [calendar,setCalendar]=useState<ApprovedCalendar|null>(null);
  const [draft,setDraft]=useState<Record<string,DayStatus>>({});
  const [page,setPage]=useState(0);
  const [error,setError]=useState('');
  const today=useMemo(riyadhToday,[]);
  const allDates=useMemo(()=>Object.keys(draft).sort(),[draft]);
  const shown=useMemo(()=>allDates.slice(page*30,page*30+30),[allDates,page]);
  const allowed=enabled && !isViewAsActive && !isShowcaseActive;
  const access=useRef(allowed);
  access.current=allowed;
  const reads=useRef(createManpowerAsyncGuard()).current;
  const mutations=useRef(createManpowerAsyncGuard()).current;
  useEffect(()=>{
    access.current=allowed;
    if(!allowed){setOpen(false);setDraft({});setCalendar(null);setBusy(false);}
    return ()=>{access.current=false;reads.invalidate();mutations.invalidate();};
  },[allowed,reads,mutations]);
  async function load() {
    if(!access.current) return;
    const token=reads.begin();if(!token)return;
    setBusy(true);setError('');
    try {
      const api=httpsCallable(cloudFunctions,'manpowerOfficialCalendarApi');
      const result=(await api({action:'read'})).data as {ok?:boolean;calendar?:ApprovedCalendar|null};
      const data=result?.calendar||null;
      if(!access.current||!reads.isCurrent(token))return;
      setCalendar(data);
      setDraft(Object.keys(data?.days||{}).length ? data!.days : {});
    } catch {if(access.current&&reads.isCurrent(token))setError('Working calendar is unavailable. Try again.');}
    finally {if(reads.finish(token)&&access.current)setBusy(false);}
  }
  function generate() {
    if(!allowed||busy) return;
    const proposal=preparedDays(today);
    setDraft((prev)=>({...proposal,...Object.fromEntries(Object.entries(prev).filter(([key])=>key>=today&&key<plusDays(today,MAX_DAYS)))}));
    setPage(0);setError('');
  }
  function toggle(key:string) {
    setDraft((prev)=>({...prev,[key]:prev[key]==='workday'?'non_workday':'workday'}));
  }
  async function approve() {
    if(!allowed || busy || Object.keys(draft).length===0) return;
    Alert.alert('Approve working days?', 'Confirm the dates and official holidays for your organization.',[
      {text:'Review',style:'cancel'},
      {text:'Approve',onPress:async()=>{
        if(!access.current)return;
        const token=mutations.begin();if(!token)return;
        setBusy(true);setError('');
        try {
          const api=httpsCallable(cloudFunctions,'manpowerOfficialCalendarApi');
          await api({action:'approve',days:draft,expectedRevision:calendar?.revision||0});
          if(!access.current||!mutations.isCurrent(token))return;
          await load();
          if(access.current&&mutations.isCurrent(token))setOpen(false);
        } catch {if(access.current&&mutations.isCurrent(token))setError('Dates changed or could not be approved. Please refresh and review.');}
        finally {if(mutations.finish(token)&&access.current)setBusy(false);}
      }},
    ]);
  }
  async function toggleDelivery() {
    if(!allowed || busy || !calendar) return;
    const next=calendar.manpowerDeliveryEnabled!==true;
    Alert.alert(next?'Enable Manpower reminders?':'Pause Manpower reminders?',
      next?'Requests will be scheduled at 1:00 PM on certified working days. Confirm before enabling.'
        :'Manpower reminders will be paused. Responses already accepted are retained.',[
        {text:'Cancel',style:'cancel'},
        {text:next?'Enable':'Pause',style:next?'default':'destructive',onPress:async()=>{
          if(!access.current)return;
          const token=mutations.begin();if(!token)return;
          setBusy(true);setError('');
          try {
            const api=httpsCallable(cloudFunctions,'manpowerOfficialCalendarApi');
            await api({action:'set_delivery',enabled:next,expectedRevision:calendar.revision,confirmDelivery:next});
            if(!access.current||!mutations.isCurrent(token))return;
            invalidateManpowerReleaseCache();
            await load();
          } catch {if(access.current&&mutations.isCurrent(token))setError('Could not update reminders. Refresh and try again.');}
          finally {if(mutations.finish(token)&&access.current)setBusy(false);}
        }},
      ]);
  }
  if(!allowed) return null;
  return <View style={s.root}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open official working calendar" style={s.heading}
      onPress={()=>{setOpen((v)=>!v);if(!open) void load();}}>
      <View style={s.icon}><Ionicons name="calendar-outline" size={22} color={colors.coral}/></View>
      <View style={{flex:1}}><Text style={s.title}>Official Working Calendar</Text><Text style={s.subtitle}>Confirm workdays and holidays for staffing requests</Text></View>
      <Ionicons name={open?'chevron-up':'chevron-down'} size={19} color={palette.text}/>
    </TouchableOpacity>
    {open && <View style={s.inner}>
      {busy && <ActivityIndicator color={colors.coral}/>}
      {!!error && <Text style={s.warning} accessibilityRole="alert">{error}</Text>}
      <View style={s.meta}><Text style={s.status}>{calendar?'Approved dates available':'No approved dates yet'}</Text>
        <TouchableOpacity style={s.pill} onPress={generate} disabled={busy}><Text style={s.pillText}>Prepare 90 days</Text></TouchableOpacity>
      </View>
      {calendar ? <TouchableOpacity disabled={busy} accessibilityRole="button"
        accessibilityLabel={calendar.manpowerDeliveryEnabled?'Pause Manpower reminders':'Enable Manpower reminders'}
        onPress={()=>void toggleDelivery()} style={[s.save,{backgroundColor:calendar.manpowerDeliveryEnabled?colors.navy:colors.sage,marginBottom:12}]}>
        <Ionicons name={calendar.manpowerDeliveryEnabled?'pause-circle-outline':'notifications-outline'} size={19} color="#fff"/>
        <Text style={s.saveText}>{calendar.manpowerDeliveryEnabled?'Pause reminders':'Enable reminders'}</Text>
      </TouchableOpacity> : null}
      {allDates.length>0 && <>
        <Text style={s.note}>Review each date before approving. Select a date to change its status.</Text>
        <ScrollView nestedScrollEnabled style={s.list} contentContainerStyle={s.days}>
        {shown.map((date)=><TouchableOpacity key={date} accessibilityRole="button" accessibilityLabel={`${date} ${draft[date]}`} onPress={()=>toggle(date)} style={s.day}>
          <Text style={s.date}>{date}</Text>
          <Text style={[s.tag,draft[date]==='workday'?s.work:s.off]}>{draft[date]==='workday'?'Working day':'Off / Holiday'}</Text>
        </TouchableOpacity>)}
        </ScrollView>
        <View style={s.pages}><TouchableOpacity disabled={page===0} onPress={()=>setPage((v)=>v-1)} style={s.pill}><Text style={s.pillText}>Previous</Text></TouchableOpacity>
          <Text style={s.pageLabel}>{page+1} / {Math.ceil(allDates.length/30)}</Text>
          <TouchableOpacity disabled={(page+1)*30>=allDates.length} onPress={()=>setPage((v)=>v+1)} style={s.pill}><Text style={s.pillText}>Next</Text></TouchableOpacity></View>
        <TouchableOpacity disabled={busy} accessibilityRole="button" accessibilityLabel="Approve official working dates" style={s.save} onPress={()=>void approve()}>
          <Ionicons name="checkmark-circle-outline" size={19} color="#fff"/><Text style={s.saveText}>Approve dates</Text>
        </TouchableOpacity>
      </>}
    </View>}
  </View>;
}
const createStyles=(palette:PremiumAppearancePalette)=>StyleSheet.create({
  root:{borderRadius:22,backgroundColor:palette.surface,borderWidth:1,borderColor:palette.border,marginVertical:10,...shadow.soft},
  heading:{flexDirection:'row',alignItems:'center',gap:10,padding:14},
  icon:{height:40,width:40,backgroundColor:palette.accentSoft,alignItems:'center',justifyContent:'center',borderRadius:14},
  title:{fontSize:15,color:palette.text,fontWeight:'900'},subtitle:{fontSize:11,color:palette.secondary,marginTop:3},
  inner:{paddingHorizontal:14,paddingBottom:14},meta:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:8},
  status:{fontSize:11,fontWeight:'700',color:palette.text,flex:1},note:{fontSize:11,color:palette.secondary,marginVertical:9},
  pill:{borderWidth:1,borderColor:palette.border,borderRadius:12,padding:9},
  pillText:{fontSize:11,fontWeight:'800',color:colors.coral},warning:{color:colors.red,fontSize:12,marginVertical:8},
  list:{maxHeight:285},days:{gap:5},
  day:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderRadius:10,padding:10,backgroundColor:palette.background},
  date:{fontSize:12,fontWeight:'700',color:palette.text},tag:{fontSize:11,fontWeight:'800'},
  work:{color:palette.success},off:{color:colors.coral},pages:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginVertical:12},
  pageLabel:{fontSize:11,color:palette.secondary,fontWeight:'800'},
  save:{flexDirection:'row',gap:9,alignItems:'center',justifyContent:'center',minHeight:48,borderRadius:14,backgroundColor:colors.coral},
  saveText:{color:'#fff',fontSize:14,fontWeight:'900'},
});
