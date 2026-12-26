import { TextInput } from '../components/AppearanceTextInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { submitProtectedManpowerReply, type ManpowerService } from './manpowerOperationalService';
import { validateReplyForm } from './manpowerExperienceContract';
import { createManpowerAsyncGuard } from './manpowerAsyncGuard';
import { usePremiumAppearance, usePremiumStyles } from '../appearance/PremiumAppearanceContext';
import type { PremiumAppearancePalette } from '../appearance/premiumAppearancePolicy';

export type ManpowerReplySelection = {
  requestId: string;
  service: ManpowerService;
  notificationId: string;
};
const LABELS: Record<ManpowerService,string> = {
  critical_care: 'Critical Care', general_care: 'General Care',
  ambulatory_er: 'Emergency Department', ambulatory_clinics: 'Ambulatory Clinics',
};
const INPUTS = [
  {key:'PFT',label:'PFT'}, {key:'PR',label:'PR'}, {key:'BRONCH',label:'Bronchoscopy'},
] as const;
const EMPTY = Object.freeze({total:'',PFT:'',PR:'',BRONCH:''});
export default function ManpowerReplySheet({selection,onClose,onSaved}: {
  selection: ManpowerReplySelection | null;
  onClose: () => void;
  onSaved: (notificationId:string) => Promise<void>;
}) {
  const {palette} = usePremiumAppearance();
  const s = usePremiumStyles(createStyles);
  const [form,setForm] = useState({...EMPTY});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const operation = useRef(createManpowerAsyncGuard()).current;
  useEffect(() => {
    operation.invalidate();setForm({...EMPTY});setError('');setBusy(false);
    return () => operation.invalidate();
  }, [selection?.requestId,selection?.service,selection?.notificationId,operation]);
  const value = useMemo(() => selection ? validateReplyForm(selection.service,form) : null,
    [selection?.service,form]);
  const clinic = selection?.service === 'ambulatory_clinics';
  async function submit() {
    if (!selection || busy || value === null) return;
    const token = operation.begin();
    if (!token) return;
    setBusy(true);setError('');
    try {
      await submitProtectedManpowerReply(selection.requestId,value);
      if (!operation.isCurrent(token)) return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(()=>undefined);
      await onSaved(selection.notificationId).catch(() => undefined);
      if (operation.isCurrent(token)) onClose();
    } catch {
      if (operation.isCurrent(token)) setError('Could not save your response. Please check the details and try again.');
    } finally {if (operation.finish(token)) setBusy(false);}
  }
  function field(key:keyof typeof EMPTY,label:string) {
    return <View key={key} style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={s.input} keyboardType="number-pad" maxLength={15}
        autoCorrect={false} value={form[key]} editable={!busy}
        onChangeText={(next) => {setForm((prev)=>({...prev,[key]:next}));setError('');}}
        placeholder="Enter a number" placeholderTextColor={palette.secondary}
        accessibilityLabel={`${label} staffing needed`}
      />
    </View>;
  }
  return <Modal visible={!!selection} transparent animationType="slide" onRequestClose={() => {if(!busy) onClose();}}>
    <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS==='ios'?'padding':undefined}>
      <SafeAreaView style={s.sheet} edges={['bottom']}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>
          <View style={s.head}>
            <View style={s.headingIcon}><Ionicons name="people-outline" size={24} color={colors.coral}/></View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close staffing response"
              onPress={onClose} disabled={busy} style={s.close}>
              <Ionicons name="close" size={22} color={palette.text}/>
            </TouchableOpacity>
          </View>
          <Text style={s.kicker}>MANPOWER NEEDED</Text>
          <Text style={s.title}>{selection ? LABELS[selection.service] : ''}</Text>
          <Text style={s.subtitle}>How many staff will be needed? Submit by 4:00 PM.</Text>
          {clinic
            ? INPUTS.map(({key,label}) => field(key,label))
            : field('total','Staff needed')}
          {selection?.service==='general_care' && <Text style={s.hint}>Include Adult and Peds CCRT together (minimum 2).</Text>}
          {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          <TouchableOpacity onPress={() => void submit()} disabled={busy || value===null} accessibilityRole="button"
            accessibilityState={{disabled:busy || value===null}} style={[s.button,(busy || value===null)&&s.buttonDisabled]}>
            {busy ? <ActivityIndicator size="small" color={palette.onCoralAction}/> : <Ionicons name="checkmark-circle-outline" size={19} color={palette.onCoralAction}/>}
            <Text style={s.buttonText}>{busy?'Saving...':'Submit response'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  </Modal>;
}
const createStyles = (palette: PremiumAppearancePalette) => StyleSheet.create({
  backdrop:{flex:1,backgroundColor:'rgba(6,27,53,0.55)',justifyContent:'flex-end'},
  sheet:{backgroundColor:palette.background,borderTopLeftRadius:30,borderTopRightRadius:30,maxHeight:'92%',...shadow.soft},
  scroll:{padding:22,paddingBottom:30},
  head:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},
  headingIcon:{height:50,width:50,borderRadius:18,backgroundColor:palette.accentSoft,justifyContent:'center',alignItems:'center'},
  close:{height:40,width:40,borderRadius:14,backgroundColor:palette.surface,alignItems:'center',justifyContent:'center'},
  kicker:{fontSize:10,fontWeight:'900',letterSpacing:1.5,color:colors.coral},
  title:{fontSize:24,fontWeight:'900',color:palette.text,marginTop:5},
  subtitle:{fontSize:13,color:palette.secondary,marginBottom:20,marginTop:8,lineHeight:19},
  field:{marginBottom:14},label:{fontSize:13,fontWeight:'800',color:palette.text,marginBottom:7},
  input:{backgroundColor:palette.surface,borderRadius:16,borderWidth:1,borderColor:palette.fieldBorder,
    paddingHorizontal:16,height:54,color:palette.text,fontSize:18,fontWeight:'700'},
  hint:{color:palette.secondary,fontSize:12,lineHeight:17,marginBottom:10},
  error:{color:palette.errorText,fontSize:12,fontWeight:'600',marginVertical:10},
  button:{minHeight:54,borderRadius:16,backgroundColor:palette.coralAction,flexDirection:'row',gap:10,
    justifyContent:'center',alignItems:'center',marginTop:8},
  buttonDisabled:{opacity:0.52},buttonText:{color:palette.onCoralAction,fontSize:15,fontWeight:'900'},
});
