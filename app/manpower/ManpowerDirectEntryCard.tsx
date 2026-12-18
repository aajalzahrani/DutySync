/**
 * Scoped, server-proven Chair / Acting Chair direct entry within Load Stats.
 * The server alone selects department, calendar date, shift and recipient.
 * This component never grants general Load Stats edit rights.
 */
import React, {useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import {TextInput} from '../components/AppearanceTextInput';
import Ionicons from '../icons/DutySyncIonicons';
import {useAppSession} from '../session/AppSessionContext';
import {useManpowerRuntimeRelease} from './manpowerRuntimeRelease';
import {readManpowerDirectChoices,submitManpowerDirectChoice,
  type ManpowerDirectChoice,type ManpowerReply} from './manpowerOperationalService';
import {usePremiumAppearance} from '../appearance/PremiumAppearanceContext';

const labels:Record<ManpowerDirectChoice['service'],string>={
  critical_care:'CC',general_care:'GC',ambulatory_er:'ER',ambulatory_clinics:'Clinics',
};
const empty=()=>({total:'',PFT:'',PR:'',BRONCH:''});
function number(value:string):number|null {
  if (!/^(0|[1-9][0-9]{0,5})$/.test(value)) return null;
  const result=Number(value);
  return Number.isSafeInteger(result)?result:null;
}
export default function ManpowerDirectEntryCard({isDemo=false}: {isDemo?:boolean}) {
  const session=useAppSession();
  const {palette}=usePremiumAppearance();
  const enabled=session.verificationStatus==='verified' && !session.isViewAsActive
    && !session.isShowcaseActive && !isDemo;
  const release=useManpowerRuntimeRelease(enabled);
  const [choices,setChoices]=useState<readonly ManpowerDirectChoice[]>([]);
  const [selected,setSelected]=useState('');
  const [form,setForm]=useState(empty);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const generation=useRef(0);
  const scope=String(session.authUid||'');
  useEffect(()=>{
    const token=++generation.current;
    setChoices([]);setSelected('');setForm(empty());setBusy(false);setMessage('');
    if (!enabled || !release.operational || !scope) return;
    void readManpowerDirectChoices().then((next)=>{
      if(generation.current!==token) return;
      setChoices(next);
      setSelected(next.find((row)=>row.state==='open')?.targetId || next[0]?.targetId || '');
    }).catch(()=>{
      if(generation.current===token) setMessage('Staffing entry is temporarily unavailable.');
    });
    return ()=>{generation.current+=1;};
  },[enabled,release.operational,scope]);
  const choice=choices.find(row=>row.targetId===selected)||null;
  const clinic=choice?.service==='ambulatory_clinics';
  const reply=useMemo<ManpowerReply|null>(()=>{
    if (!choice || choice.state!=='open') return null;
    if (clinic) {
      const PFT=number(form.PFT),PR=number(form.PR),BRONCH=number(form.BRONCH);
      return PFT===null||PR===null||BRONCH===null?null:{PFT,PR,BRONCH};
    }
    const total=number(form.total);
    return total===null || (choice.service==='general_care' && total<2)?null:total;
  },[choice,clinic,form]);
  if (!enabled || !release.operational || !choices.length) return null;
  async function save() {
    if (!choice || reply===null || busy) return;
    const token=generation.current;
    setBusy(true);setMessage('');
    try {
      await submitManpowerDirectChoice({targetId:choice.targetId,value:reply});
      if (generation.current!==token) return;
      setChoices(previous=>previous.map(row=>row.targetId===choice.targetId
        ? {...row,state:'accepted',value:reply} : row));
      setMessage('Staffing need saved.');
    } catch {
      if (generation.current===token) setMessage('Could not save. Please refresh and try again.');
    } finally {if(generation.current===token)setBusy(false);}
  }
  const styles=StyleSheet.create({
    card:{borderRadius:20,backgroundColor:palette.surface,padding:18,marginTop:12,marginBottom:8},
    title:{fontSize:17,fontWeight:'800',color:palette.text},
    hint:{fontSize:12,color:palette.secondary,lineHeight:18,marginTop:7,marginBottom:12},
    tabs:{flexDirection:'row',flexWrap:'wrap',gap:8,marginBottom:12},
    chip:{borderWidth:1,borderColor:palette.fieldBorder,borderRadius:12,paddingHorizontal:13,paddingVertical:9},
    chipText:{fontSize:12,fontWeight:'800',color:palette.text},
    active:{backgroundColor:palette.accentSoft},
    label:{fontSize:12,fontWeight:'700',color:palette.text,marginBottom:6},
    input:{borderWidth:1,borderColor:palette.fieldBorder,backgroundColor:palette.background,
      borderRadius:12,paddingHorizontal:12,minHeight:47,fontSize:16,color:palette.text,marginBottom:12},
    button:{borderRadius:14,minHeight:48,backgroundColor:palette.coralAction,justifyContent:'center',
      flexDirection:'row',gap:8,alignItems:'center'},
    buttonText:{fontSize:14,fontWeight:'800',color:palette.onCoralAction},
    message:{fontSize:12,color:palette.text,marginTop:10},
  });
  function input(field:keyof ReturnType<typeof empty>,label:string) {
    return <View key={field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} keyboardType="number-pad" maxLength={6}
        value={form[field]} editable={!busy} placeholder="Staff needed"
        placeholderTextColor={palette.secondary} accessibilityLabel={`${label} staff needed`}
        onChangeText={(value)=>{setForm(previous=>({...previous,[field]:value}));setMessage('');}}/>
    </View>;
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Manpower Needed</Text>
    <Text style={styles.hint}>Enter the staffing need for your assigned department. 1–4 PM.</Text>
    <View style={styles.tabs}>{choices.map(row=><TouchableOpacity key={row.targetId}
      accessibilityRole="button" accessibilityState={{selected:row.targetId===selected}}
      style={[styles.chip,row.targetId===selected&&styles.active]}
      onPress={()=>{setSelected(row.targetId);setForm(empty());setMessage('');}}>
      <Text style={styles.chipText}>{labels[row.service]} · {row.shift==='CLINIC'?'Clinic':'Night'}</Text>
      <Text style={styles.hint}>{row.dateKey}</Text>
    </TouchableOpacity>)}</View>
    {choice?.state==='accepted' ? <Text style={styles.hint}>
      Saved: {typeof choice.value==='number' ? `${choice.value} staff`
        : choice.value ? `PFT ${choice.value.PFT} · PR ${choice.value.PR} · Bronch ${choice.value.BRONCH}` : 'Completed'}
    </Text> : choice ? <>
      {clinic ? <>{input('PFT','PFT')}{input('PR','PR')}{input('BRONCH','Bronchoscopy')}</>
        : input('total','Staff needed')}
      {choice.service==='general_care' &&
        <Text style={styles.hint}>Include Adult and Peds CCRT together (minimum 2).</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{disabled:busy||reply===null}}
        disabled={busy||reply===null} style={[styles.button,(busy||reply===null)&&{opacity:0.5}]}
        onPress={()=>void save()}>
        {busy ? <ActivityIndicator size="small" color={palette.onCoralAction}/>
          : <Ionicons name="checkmark-circle-outline" size={19} color={palette.onCoralAction}/>}
        <Text style={styles.buttonText}>{busy?'Saving...':'Save Manpower Needed'}</Text>
      </TouchableOpacity>
    </> : null}
    {!!message && <Text accessibilityRole="alert" style={styles.message}>{message}</Text>}
  </View>;
}
