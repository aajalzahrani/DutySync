import React,{useEffect,useRef,useState} from 'react';
import {StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import {shadow} from '../theme';
import {PREMIUM_APPEARANCE_ENABLED, type PremiumAppearanceMode, type PremiumAppearancePalette} from './premiumAppearancePolicy';
import {usePremiumAppearance,usePremiumStyles} from './PremiumAppearanceContext';
// Installed binaries force native Light. Manual Dark is supported in JS;
// System is deliberately not advertised until an independently verified build.
const MODES:ReadonlyArray<{value:PremiumAppearanceMode;label:string;icon:'sunny-outline'|'moon-outline'}>=[
  {value:'light',label:'Light',icon:'sunny-outline'},
  {value:'dark',label:'Dark',icon:'moon-outline'},
];
export default function PremiumAppearanceModeSelector(){
  const {mode,setMode,palette}=usePremiumAppearance();
  const s=usePremiumStyles(createStyles);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const active=useRef(true),saving=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  if(!PREMIUM_APPEARANCE_ENABLED)return null;
  return <View style={s.shell}>
    <View style={s.header}><Ionicons name="color-palette-outline" size={20} color={palette.accent}/>
      <View style={{flex:1}}><Text style={s.title}>Appearance</Text>
      </View></View>
    <View style={s.options}>{MODES.map((item)=>{
      const selected=mode===item.value;
      return <TouchableOpacity key={item.value} accessibilityRole="radio"
        accessibilityState={{selected,disabled:busy}} disabled={busy}
        accessibilityLabel={`${item.label} appearance`}
        onPress={()=>{
          if(saving.current)return;
          saving.current=true;setBusy(true);setError('');
          void setMode(item.value).catch(()=>{if(active.current)setError('Could not save appearance. Please try again.');})
            .finally(()=>{saving.current=false;if(active.current)setBusy(false);});
        }}
        style={[s.option,selected&&s.selected]}>
        <Ionicons name={item.icon} size={19} color={selected?palette.accent:palette.secondary}/>
        <Text style={[s.optionText,selected&&s.selectedText]}>{item.label}</Text>
      </TouchableOpacity>;
    })}</View>
    {error ? <Text style={s.subtitle} accessibilityRole="alert">{error}</Text> : null}
  </View>;
}
const createStyles=(palette:PremiumAppearancePalette)=>StyleSheet.create({
  shell:{marginVertical:12,backgroundColor:palette.surface,borderRadius:22,borderWidth:1,borderColor:palette.border,padding:15,...shadow.soft},
  header:{flexDirection:'row',alignItems:'center',gap:11,marginBottom:14},title:{color:palette.text,fontSize:15,fontWeight:'900'},
  subtitle:{color:palette.secondary,fontSize:12,marginTop:3},options:{flexDirection:'row',gap:8},
  option:{flex:1,alignItems:'center',justifyContent:'center',gap:7,minHeight:68,borderRadius:14,backgroundColor:palette.background,borderWidth:1,borderColor:palette.border},
  selected:{backgroundColor:palette.accentSoft,borderColor:palette.accent},optionText:{fontSize:12,fontWeight:'800',color:palette.secondary},
  selectedText:{color:palette.accent},
});
