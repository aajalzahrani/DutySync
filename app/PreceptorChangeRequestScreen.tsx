import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { TextInput } from './components/AppearanceTextInput';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { colors } from './theme';
import Ionicons from './icons/DutySyncIonicons';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { decidePreceptorChange, loadPreceptorChangeDetails } from './traineeAttendance/traineeAttendanceService';
import type { PreceptorChangeDetails } from './traineeAttendance/traineeAttendanceTypes';
export default function PreceptorChangeRequestScreen({ navigation, route }: any) {
  const ui = useDutySyncUI(), color = useAppearanceColor();
  const fg = color(colors.text, 'text'), muted = color(colors.mutedText, 'secondary'), accent = color('#6651C7','violet'), border = color('#E5E6F2','border');
  const requestId = String(route?.params?.requestId || '');
  const [details, setDetails] = useState<PreceptorChangeDetails | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [query, setQuery] = useState(''), [selected, setSelected] = useState(''), [declining, setDeclining] = useState(false), [reason, setReason] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(''); setDetails(null); setSelected('');
    try { setDetails(await loadPreceptorChangeDetails(requestId)); }
    catch { setError('This request is unavailable for your account.'); }
    finally { setLoading(false); }
  }, [requestId]);
  useEffect(() => { void load(); const off = navigation?.addListener?.('focus', () => { void load(); }); return () => off?.(); }, [load, navigation]);
  async function decide(decision: 'approve' | 'decline') {
    if (busy || !details?.canDecide || (decision === 'approve' ? !selected : !reason.trim())) return;
    setBusy(true); setError('');
    try { await decidePreceptorChange({ requestId, decision, ...(decision === 'approve' ? { trainerEmployeeId: selected } : { reason: reason.trim() }) }); setDeclining(false); setReason(''); await load(); }
    catch { setError('The request or duty may have changed. Refresh and try again.'); }
    finally { setBusy(false); }
  }
  const request = details?.request;
  const field = { borderWidth: 1, borderColor: border, borderRadius: 14, padding: 12, color: fg, minHeight: 46 };
  function button(label: string, onPress: () => void, disabled = false, secondary = false) { return <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ minHeight: 48, borderRadius: 15, backgroundColor: secondary ? 'transparent' : '#6651C7', borderWidth: secondary ? 1 : 0, borderColor: border, alignItems: 'center', justifyContent: 'center', opacity: disabled ? .5 : 1, paddingHorizontal: 10 }}><Text style={{ color: secondary ? fg : '#FFFFFF', fontWeight: '800' }}>{label}</Text></TouchableOpacity>; }
  return <SafeAreaView edges={['top','bottom']} style={ui.screen}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}><View style={{ width: '100%', maxWidth: 700, alignSelf: 'center', gap: 12 }}>
    <LinearGradient colors={['#071C38','#183E62','#284067']} style={{ padding: 20, borderRadius: 26, gap: 10 }}><TouchableOpacity accessibilityLabel="Go back" accessibilityRole="button" onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} style={{ minHeight: 44, justifyContent: 'center' }}><Ionicons name="chevron-back" size={25} color="#FFFFFF" /></TouchableOpacity><Text style={{ color: '#C5D5F0', fontSize: 12, fontWeight: '800' }}>CLINICAL EDUCATION · DUTY SUPPORT</Text><Text style={{ color: '#FFFFFF', fontSize: 27, fontWeight: '900' }}>Preceptor change request</Text><Text style={{ color: '#DCE7F8', lineHeight: 20 }}>Verified assignment · Supervisor On Duty</Text></LinearGradient>
    {loading && <ActivityIndicator color={accent} />}
    {request && <PremiumCard style={{ gap: 11 }}><Text style={{ color: accent, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' }}>{request.status === 'changed' ? 'Assignment or duty changed' : request.status}</Text><Text style={{ color: fg, fontSize: 22, fontWeight: '900' }}>{request.traineeName || 'Orientee'}</Text><Text style={{ color: muted }}>{request.date} · {request.area.toUpperCase()} · {request.shift === 'night' ? 'Night' : 'Day'}</Text><View style={{ gap: 5, borderTopWidth: 1, borderColor: border, paddingTop: 12 }}><Text style={{ color: muted }}>Preceptor</Text><Text style={{ color: fg, fontWeight: '800' }}>{request.preceptorName} · ID {request.preceptorEmployeeId}</Text><Text style={{ color: muted, marginTop: 4 }}>Supervisor On Duty</Text><Text style={{ color: fg, fontWeight: '800' }}>{request.supervisorName}</Text><Text style={{ color: muted, marginTop: 4 }}>Reason</Text><Text style={{ color: fg, lineHeight: 20 }}>{request.reason}</Text></View>{!!request.replacementName && <Text style={{ color: fg, fontWeight: '800' }}>New Preceptor: {request.replacementName}</Text>}{!!request.decisionReason && <Text style={{ color: fg }}>{request.decisionReason}</Text>}</PremiumCard>}
    {details?.canDecide && <PremiumCard style={{ gap: 12 }}>
      {details.requiresEventAction ? <><Text style={{ color: fg, fontWeight: '900', fontSize: 18 }}>Event coverage is active</Text><Text style={{ color: muted, lineHeight: 20 }}>Use Events to amend the active coverage. This request cannot overwrite an Event assignment.</Text>{button(details.eventId ? 'Open Event' : 'Open Events', () => navigation.navigate('Events', details.eventId ? { eventId: details.eventId } : {}), busy, true)}</> : <><Text style={{ color: fg, fontWeight: '900', fontSize: 18 }}>Select replacement</Text><TextInput accessibilityLabel="Filter eligible Preceptors" placeholder="Name or employee ID" value={query} onChangeText={setQuery} style={field} editable={!busy} />{details.candidates.filter(c => `${c.employeeName} ${c.employeeId}`.toLowerCase().includes(query.trim().toLowerCase())).map(c => <TouchableOpacity key={c.employeeId} accessibilityRole="button" accessibilityState={{ selected: selected === c.employeeId }} disabled={busy} onPress={() => { setSelected(c.employeeId); setDeclining(false); }} style={{ minHeight: 58, borderRadius: 14, borderWidth: 1, borderColor: selected === c.employeeId ? accent : border, padding: 12, gap: 4 }}><Text style={{ color: fg, fontWeight: '800' }}>{c.employeeName} · ID {c.employeeId}</Text><Text style={{ color: muted }}>{c.area.toUpperCase()} · {c.shiftCode}</Text></TouchableOpacity>)}{!details.candidates.length && <Text style={{ color: muted }}>No eligible replacements available.</Text>}{button(busy ? 'Saving...' : 'Confirm assignment', () => void decide('approve'), busy || !selected || declining)}</>}
      {declining ? <><TextInput accessibilityLabel="Reason for declining" placeholder="Reason for declining (required)" value={reason} onChangeText={setReason} maxLength={500} multiline editable={!busy} style={[field, { minHeight: 90 }]} />{button('Confirm decline', () => void decide('decline'), busy || !reason.trim(), true)}{button('Cancel', () => setDeclining(false), busy, true)}</> : button('Decline request', () => setDeclining(true), busy, true)}
    </PremiumCard>}
    {!!error && <PremiumCard><Text style={{ color: fg, lineHeight: 20 }}>{error}</Text></PremiumCard>}
    {!loading && button('Refresh', () => void load(), busy, true)}
  </View></ScrollView></SafeAreaView>;
}
