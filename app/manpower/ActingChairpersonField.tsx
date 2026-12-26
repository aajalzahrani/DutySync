import { TextInput } from '../components/AppearanceTextInput';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { usePremiumAppearance, usePremiumStyles } from '../appearance/PremiumAppearanceContext';
import type { PremiumAppearancePalette } from '../appearance/premiumAppearancePolicy';
import {
  loadManpowerChairpersons,
  searchEmployeeAuthorityRecords,
  type ManpowerChairpersonConfiguration,
} from '../employeeAuthorityService';

/** The coordinated Firebase + Rules + native release must be ready before activation. */
export const MANPOWER_ACTING_FORM_ENABLED = true;
// UX may offer Acting only for operational absences; server independently
// enforces the same approved absence set and all appointment permissions.
export const MANPOWER_ACTING_ABSENCE_TYPES = new Set([
  'sick_leave', 'emergency_leave', 'annual_leave', 'death_leave',
  'accompany_leave', 'absence', 'booking_leave', 'eid_alfitr_leave',
  'eid_al_fitr_leave', 'eid_fitr_leave', 'eid_aladha_leave',
  'eid_al_adha_leave', 'eid_adha_leave', 'national_day_leave',
  'saudi_foundation_day_leave', 'foundation_day_leave',
  'professional_leave', 'marriage_leave', 'paternity_leave',
  'maternity_leave', 'maternity_extended_leave', 'business_leave',
  'hajj_leave', 'unpaid_leave',
]);
export type ActingChairpersonChoice = { documentId: string; employeeId: string; fullName: string };
const cleanEmployeeId = (value: unknown) => String(value ?? '').trim().replace(/^0+/, '');
export function resolveChairpersonDepartment(config: ManpowerChairpersonConfiguration | null, employeeId: string) {
  if (!config || !employeeId) return null;
  const id = cleanEmployeeId(employeeId);
  const departments = (['critical_care', 'general_care', 'ambulatory'] as const).filter(
    (key) => config.assignments[key] && cleanEmployeeId(config.assignments[key]!.employeeId) === id,
  );
  return departments.length === 1 ? departments[0] : null;
}
export function useChairpersonAssignments(enabled: boolean) {
  const [config, setConfig] = useState<ManpowerChairpersonConfiguration | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) { setConfig(null); setLoading(false); setError(''); return; }
    let active = true;
    setLoading(true);
    setError('');
    void loadManpowerChairpersons().then((next) => {
      if (active) setConfig(next);
    }).catch(() => {
      if (active) { setConfig(null); setError('Department assignments are temporarily unavailable.'); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled]);
  return {config, loading, error};
}

export default function ActingChairpersonField({
  value, onChange, excludeEmployeeId, heading = 'Acting Department Chairperson',
}: {
  value: ActingChairpersonChoice | null;
  onChange: (next: ActingChairpersonChoice | null) => void;
  excludeEmployeeId: string;
  heading?: string;
}) {
  const s = usePremiumStyles(createStyles);
  const {palette} = usePremiumAppearance();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ActingChairpersonChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  useEffect(() => {
    const q = query.trim();
    const serial = ++sequence.current;
    setError('');
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    setResults([]);
    setSearching(true);
    const timeout = setTimeout(() => {
      void searchEmployeeAuthorityRecords(q).then((rows) => {
        if (serial !== sequence.current) return;
        setResults(rows.filter((item) =>
          item.isActive === true && !!item.hasAuthUid &&
          String(item.role || '').toLowerCase() !== 'orientee' &&
          cleanEmployeeId(item.employeeId) !== cleanEmployeeId(excludeEmployeeId)
        ).slice(0, 8).map((item) => ({
          documentId: String(item._docId || item.employeeDocumentId || ''),
          employeeId: String(item.employeeId || ''),
          fullName: String(item.fullName || ''),
        })).filter((item) => !!item.documentId && !!item.employeeId && !!item.fullName));
      }).catch(() => { if (serial === sequence.current) { setResults([]);setError('Could not load employees. Please try again.'); } })
        .finally(() => { if (serial === sequence.current) setSearching(false); });
    }, 380);
    return () => { clearTimeout(timeout);sequence.current++; };
  }, [query, excludeEmployeeId]);
  return (
    <View style={s.shell}>
      <View style={s.titleRow}>
        <View style={s.icon}><Ionicons name="people-outline" size={20} color={colors.coral} /></View>
        <View style={{flex:1}}>
          <Text style={s.title}>{heading}</Text>
          <Text style={s.caption}>For the selected period</Text>
        </View>
      </View>
      {value ? (
        <View style={s.selected}>
          <View style={{flex:1}}>
            <Text style={s.person}>{value.fullName}</Text>
            <Text style={s.caption}>{value.employeeId}</Text>
          </View>
          <TouchableOpacity onPress={() => { onChange(null); setQuery(''); }} accessibilityRole="button" accessibilityLabel="Change Acting Department Chairperson">
            <Ionicons name="close-circle" size={24} color={colors.coral} />
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={s.searchRow}>
            <Ionicons name="search-outline" size={19} color={colors.coral} />
            <TextInput style={s.search} placeholder="Search employee by name" placeholderTextColor={palette.secondary}
              autoCorrect={false} value={query} onChangeText={setQuery} accessibilityLabel="Search Acting Department Chairperson" />
            {searching ? <ActivityIndicator color={colors.coral} size="small" /> : null}
          </View>
          {error ? <Text style={s.caption} accessibilityRole="alert">{error}</Text> : null}
          {!searching && !error && query.trim().length >= 2 && results.length === 0 ? <Text style={s.caption}>No employees found</Text> : null}
          {results.map((item) => (
            <TouchableOpacity key={item.documentId} style={s.result} onPress={() => { onChange(item); setQuery(''); }} accessibilityRole="button" accessibilityLabel={`Select ${item.fullName}`}>
              <View style={{flex:1}}><Text numberOfLines={1} style={s.person}>{item.fullName}</Text><Text style={s.caption}>{item.employeeId}</Text></View>
              <Ionicons name="checkmark-circle-outline" size={22} color={colors.coral} />
            </TouchableOpacity>
          ))}
        </>
      )}
    </View>
  );
}
const createStyles = (palette: PremiumAppearancePalette) => StyleSheet.create({
  shell:{backgroundColor:palette.surface,borderRadius:22,borderWidth:1,borderColor:palette.border,padding:15,marginVertical:12,...shadow.soft},
  titleRow:{flexDirection:'row',alignItems:'center',gap:11,marginBottom:12},
  icon:{width:42,height:42,borderRadius:15,backgroundColor:colors.coralSoft,alignItems:'center',justifyContent:'center'},
  title:{color:palette.text,fontWeight:'900',fontSize:15},caption:{color:palette.secondary,fontSize:12,marginTop:3},
  searchRow:{borderWidth:1,borderColor:palette.fieldBorder,borderRadius:14,paddingHorizontal:12,minHeight:50,flexDirection:'row',alignItems:'center',gap:8,backgroundColor:palette.surface},
  search:{color:palette.text,flex:1,minWidth:0,fontSize:14,fontWeight:'600'},selected:{flexDirection:'row',alignItems:'center',backgroundColor:palette.accentSoft,borderRadius:14,padding:13},
  person:{color:palette.text,fontWeight:'800',fontSize:14},result:{paddingVertical:11,paddingHorizontal:4,borderBottomWidth:1,borderBottomColor:palette.border,flexDirection:'row',alignItems:'center'},
});
