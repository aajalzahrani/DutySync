// Patch02 V3 candidate only. Must not be installed until the server callable,
// indexed data publisher, capability rollout, and live roster proof are ready.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { auth, cloudFunctions } from '../../firebaseConfig';
import { useAppSession } from '../../session/AppSessionContext';
import { httpsCallable } from '../../viewAs/guardedFunctions';

export type SearchForm = { date:string; shift:'day'|'night'; area:string; eventType:string; durationDays:number };
type Result = { identityKey:string; scopeKey:string; epoch:string; employeeId:string; employeeName:string; duty:'ON_DUTY'|'OFF_DUTY'|'UNKNOWN'; shiftCode:string };
type State = 'ENTER_QUERY'|'SEARCHING'|'NO_MATCH'|'NO_AUTHORIZED_MATCH'|'DATA_UNAVAILABLE'|'PERMISSION_DENIED'|'NETWORK_ERROR'|'AMBIGUOUS_ID'|'MATCHES';
type Response = {version:1;state:State;items:Result[];nextCursor:string|null;refineRecommended?:boolean;sourceVersion?:string};
const message:Record<State,string> = {
  ENTER_QUERY:'Enter a name, part of a name, or a complete Employee ID.', SEARCHING:'Searching…',
  NO_MATCH:'No matching employees.', NO_AUTHORIZED_MATCH:'No matching employees.',
  DATA_UNAVAILABLE:'Employee search is temporarily unavailable. Try again.',
  PERMISSION_DENIED:'Employee search is unavailable for this session.', NETWORK_ERROR:'Could not connect. Try again.',
  AMBIGUOUS_ID:'This Employee ID needs identity verification. Choose another search or contact support.', MATCHES:'Matching employees',
};
export default function NewEventEmployeeSearch({query,onQueryChange,form,allowedEmployeeIds,disabled,onSelect,styles:s,textColor,mutedColor}: {
  query:string;onQueryChange:(query:string)=>void;form:SearchForm;allowedEmployeeIds?:string[];
  disabled:boolean;onSelect:(result:Result)=>void;styles:any;textColor:string;mutedColor:string;
}) {
  const session=useAppSession();
  const [state,setState]=useState<State>('ENTER_QUERY'),[items,setItems]=useState<Result[]>([]),[cursor,setCursor]=useState<string|null>(null);
  const [refine,setRefine]=useState(false),[retry,setRetry]=useState(0);
  const generation=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null),busy=useRef(false);
  const uid=String(session.authUid||'');
  const eligible=!disabled&&!session.isViewAsActive&&!session.isShowcaseActive&&session.verificationStatus==='verified'&&!!uid&&auth.currentUser?.uid===uid;
  const contextKey=JSON.stringify([uid,session.canonicalRole,session.viewAsKey,form,allowedEmployeeIds||null,eligible]);
  const currentKey=useRef(contextKey);currentKey.current=contextKey;
  async function searchPage(append=false) {
    if(timer.current)clearTimeout(timer.current);
    const text=query.trim();
    if(!eligible){setItems([]);setCursor(null);setState('PERMISSION_DENIED');return;}
    if(!text){setItems([]);setCursor(null);setState('ENTER_QUERY');return;}
    if(append&&(!cursor||busy.current))return;
    const sequence=++generation.current,key=contextKey;busy.current=true;setState('SEARCHING');
    try {
      const call=httpsCallable<any,Response>(cloudFunctions,'searchNewEventEmployees'); // REQUIRED; not deployed by this package.
      const response=(await call({version:1,query:text,form,...(allowedEmployeeIds?{allowedEmployeeIds}:{}),cursor:append?cursor:null})).data;
      if(sequence!==generation.current||key!==currentKey.current||auth.currentUser?.uid!==uid)return;
      if(response.version!==1||!Array.isArray(response.items)||response.items.length>20||!Object.hasOwn(message,response.state)
        ||response.items.some(item=>!item||!/^event_(global|acting:)/.test(item.scopeKey)||!/^[-_A-Za-z0-9]{12,100}$/.test(item.epoch)
          ||typeof item.identityKey!=='string'||!item.identityKey||typeof item.employeeId!=='string'||!item.employeeId))throw Error('invalid-search-response');
      setItems(previous=>append?[...new Map([...previous,...response.items].map(x=>[x.identityKey,x])).values()]:response.items);
      setCursor(response.nextCursor);setRefine(!!response.refineRecommended);setState(response.state);
    } catch(error:any) {
      if(sequence!==generation.current||key!==currentKey.current||auth.currentUser?.uid!==uid)return;
      setItems([]);setCursor(null);
      const code=String(error?.code||'');
      setState(code.includes('permission-denied')||code.includes('unauthenticated')?'PERMISSION_DENIED':code.includes('unavailable')||code.includes('network')?'NETWORK_ERROR':'DATA_UNAVAILABLE');
    } finally {if(sequence===generation.current)busy.current=false;}
  }
  useEffect(()=>{
    generation.current++;busy.current=false;setItems([]);setCursor(null);setRefine(false);
    if(!eligible){setState('PERMISSION_DENIED');return;}
    if(!query.trim()){setState('ENTER_QUERY');return;}
    timer.current=setTimeout(()=>{void searchPage(false);},250);
    return()=>{if(timer.current)clearTimeout(timer.current);generation.current++;};
  },[query,contextKey,retry]);
  return <View style={s.lookupCard}>
    <Text style={[s.cardMiniTitle,{color:textColor}]}>Find employee</Text>
    <TextInput style={s.input} value={query} onChangeText={onQueryChange} editable={eligible}
      placeholder="Name, part of name, or Employee ID" placeholderTextColor={mutedColor}
      autoCapitalize="none" autoCorrect={false} returnKeyType="search" onSubmitEditing={()=>void searchPage(false)}
      accessibilityLabel="Search for an employee by name or Employee ID" />
    <Pressable style={s.secondaryButton} onPress={()=>void searchPage(false)} disabled={!eligible||!query.trim()||state==='SEARCHING'} accessibilityRole="button">
      <Text style={[s.secondaryButtonText,{color:textColor}]}>Search</Text>
    </Pressable>
    <Text accessibilityLiveRegion="polite" style={{color:mutedColor}}>{message[state]}</Text>
    {state==='SEARCHING'&&<ActivityIndicator />}
    <ScrollView style={{maxHeight:320}} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      {items.map(item=><Pressable key={item.identityKey} style={s.selectedEmployeeCard} disabled={!eligible||state==='SEARCHING'}
        onPress={()=>{if(eligible&&auth.currentUser?.uid===uid)onSelect(item);}} accessibilityRole="button">
        <Text style={[s.selectedEmployeeName,{color:textColor}]}>{item.employeeName}</Text>
        <Text style={{color:mutedColor}}>{item.employeeId} · {item.duty==='ON_DUTY'?'On duty':item.duty==='OFF_DUTY'?'Not on duty':'Duty not verified'}</Text>
      </Pressable>)}
    </ScrollView>
    {refine&&<Text style={{color:mutedColor}}>Refine your search or continue to further matching results.</Text>}
    {!!cursor&&state!=='SEARCHING'&&<Pressable onPress={()=>void searchPage(true)} disabled={!eligible} accessibilityRole="button"><Text style={{color:textColor}}>More matches</Text></Pressable>}
    {['NETWORK_ERROR','DATA_UNAVAILABLE'].includes(state)&&<Pressable onPress={()=>setRetry(x=>x+1)} disabled={!eligible} accessibilityRole="button"><Text style={{color:textColor}}>Try again</Text></Pressable>}
  </View>;
}
