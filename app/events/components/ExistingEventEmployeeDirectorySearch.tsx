// B137 emergency read-only lookup: uses only the already-authorized employeeDirectory
// projection, which the Events listing has used in production. Does not certify
// or mutate the new Events search index and does not read private /employees.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { collection, endAt, getDocs, limit, orderBy, query as makeQuery, startAt, where } from 'firebase/firestore';
import { auth, db } from '../../firebaseConfig';
import { useAppSession } from '../../session/AppSessionContext';
import { employeeNameSearchPrefix } from '../eventEmployeeNameSearch';

type Candidate = { employeeId:string; employeeName:string };
const MAX_RESULTS = 12;
function normalizedId(v:unknown):string {
  const value=String(v??'').normalize('NFKC').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,40}$/.test(value)) return '';
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/,'') : value;
}
function candidate(data:any):Candidate|null {
  if (data?.isActive===false) return null;
  const employeeId = normalizedId(data?.employeeIdNormalized || data?.employeeId);
  const employeeName = String(data?.fullName || data?.employeeName || '').trim();
  if (!employeeId || !employeeName || employeeName.length>160) return null;
  return {employeeId,employeeName};
}
export default function ExistingEventEmployeeDirectorySearch({query,onQueryChange,allowedEmployeeIds,disabled,onSelect,styles:s,textColor,mutedColor}:{
  query:string;onQueryChange:(value:string)=>void;allowedEmployeeIds?:string[];disabled:boolean;
  onSelect:(candidate:Candidate)=>void;styles:any;textColor:string;mutedColor:string;
}) {
  const session=useAppSession();
  const uid=String(session.authUid||'');
  const eligible=!disabled&&!session.isViewAsActive&&!session.isShowcaseActive&&session.verificationStatus==='verified'&&
    !!uid&&auth.currentUser?.uid===uid;
  const [items,setItems]=useState<Candidate[]>([]);
  const [loading,setLoading]=useState(false);
  const [notice,setNotice]=useState('Enter the first letters of a name or an Employee ID.');
  const generation=useRef(0);
  const pendingSearchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const inFlightSearchKey=useRef('');
  const inFlightGeneration=useRef(-1);
  const allowedKey=Array.isArray(allowedEmployeeIds)?allowedEmployeeIds.map(normalizedId).sort().join('|'):'all';
  const key=JSON.stringify([uid,eligible,allowedKey]);
  const currentKey=useRef(key);currentKey.current=key;
  const allowedIds=Array.isArray(allowedEmployeeIds)?new Set(allowedEmployeeIds.map(normalizedId)):null;
  async function search() {
    if(pendingSearchTimer.current){clearTimeout(pendingSearchTimer.current);pendingSearchTimer.current=null;}
    const value=String(query||'').normalize('NFKC').trim();
    const prefix=employeeNameSearchPrefix(value);
    const id=normalizedId(value);
    const context=key;
    const requestKey=JSON.stringify([context,value]);
    if(inFlightSearchKey.current===requestKey && inFlightGeneration.current===generation.current)return;
    const token=++generation.current;
    if (!eligible || (!prefix&&!id) || value.length>64) {
      setItems([]);setLoading(false);
      setNotice(eligible?'Enter at least two letters of a name or a valid Employee ID.':'Search unavailable for this session.');
      return;
    }
    setLoading(true);setItems([]);setNotice('Searching employee directory...');
    inFlightSearchKey.current=requestKey;
    inFlightGeneration.current=token;
    try {
      const requests:Promise<any>[]=[];
      if (id) requests.push(getDocs(makeQuery(collection(db,'employeeDirectory'),where('employeeIdNormalized','==',id),limit(2))));
      if (prefix) requests.push(getDocs(makeQuery(collection(db,'employeeDirectory'),orderBy('fullNameKey','asc'),startAt(prefix),endAt(prefix+'\uf8ff'),limit(MAX_RESULTS+1))));
      const batches=await Promise.all(requests);
      if (token!==generation.current||context!==currentKey.current||auth.currentUser?.uid!==uid) return;
      const byId=new Map<string,Candidate>();
      const ambiguous=new Set<string>();
      for (const batch of batches) for (const entry of batch.docs) {
        const person=candidate(entry.data());
        if(!person || (allowedIds&&!allowedIds.has(person.employeeId)) || ambiguous.has(person.employeeId)) continue;
        const previous=byId.get(person.employeeId);
        if(previous&&previous.employeeName!==person.employeeName){byId.delete(person.employeeId);ambiguous.add(person.employeeId);continue;}
        byId.set(person.employeeId,person);
      }
      const list=[...byId.values()].slice(0,MAX_RESULTS);
      setItems(list);
      setNotice(list.length?'Choose the employee. Identity will be verified before selection.':'No matching employees. Try the start of a name or an exact ID.');
    }catch{
      if(token!==generation.current||context!==currentKey.current)return;
      setItems([]);setNotice('Could not search the employee directory. Try again.');
    }finally{if(inFlightGeneration.current===token){inFlightSearchKey.current='';inFlightGeneration.current=-1;}if(token===generation.current)setLoading(false);}
  }
  useEffect(()=>{
    generation.current+=1;setItems([]);setLoading(false);
    if (!eligible){setNotice('Search unavailable for this session.');setLoading(false);return;}
    if(!query.trim()){setNotice('Enter the first letters of a name or an Employee ID.');setLoading(false);return;}
    pendingSearchTimer.current=setTimeout(()=>{pendingSearchTimer.current=null;void search();},300);
    return()=>{if(pendingSearchTimer.current)clearTimeout(pendingSearchTimer.current);pendingSearchTimer.current=null;generation.current+=1;};
  },[query,key]);
  return <View style={s.lookupCard}>
    <Text style={[s.cardMiniTitle,{color:textColor}]}>Find employee</Text>
    <TextInput style={s.input} value={query} onChangeText={onQueryChange} editable={eligible}
      placeholder="First letters of a name or Employee ID" placeholderTextColor={mutedColor}
      autoCorrect={false} autoCapitalize="none" returnKeyType="search"
      onSubmitEditing={()=>void search()} accessibilityLabel="Find employee by name or ID" />
    <Pressable style={s.secondaryButton} onPress={()=>void search()} disabled={!eligible||loading||!query.trim()} accessibilityRole="button">
      <Text style={[s.secondaryButtonText,{color:textColor}]}>Search</Text>
    </Pressable>
    <Text accessibilityLiveRegion="polite" style={{color:mutedColor}}>{notice}</Text>
    {loading&&<ActivityIndicator />}
    <ScrollView style={{maxHeight:320}} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      {items.map(item=><Pressable key={item.employeeId} style={s.selectedEmployeeCard}
        disabled={!eligible||loading} onPress={()=>{
          if(eligible&&auth.currentUser?.uid===uid){setItems([]);onSelect(item);}
        }} accessibilityRole="button">
        <Text style={[s.selectedEmployeeName,{color:textColor}]}>{item.employeeName}</Text>
        <Text style={{color:mutedColor}}>Employee ID: {item.employeeId}</Text>
      </Pressable>)}
    </ScrollView>
    {items.length>=MAX_RESULTS&&<Text style={{color:mutedColor}}>Type more letters to narrow the results.</Text>}
  </View>;
}
