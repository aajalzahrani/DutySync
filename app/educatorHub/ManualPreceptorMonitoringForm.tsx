import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { TextInput } from '../components/AppearanceTextInput';
import { PremiumCard } from '../DutySyncUI';
import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { colors } from '../theme';
import type { OrienteeHubRecord } from './educatorHubTypes';
import type { DailyClinicalProgressHistoryItem } from '../dailyClinicalProgress/dailyClinicalProgressTypes';
import { loadDailyClinicalProfile, saveManualPreceptorMonitoring, searchDailyClinicalProgressTrainees, previewExternalPreceptorMonitoring, saveExternalPreceptorMonitoring } from './educatorHubService';

type Ratings = { assignmentQuality?: 1 | 2; statisticsAccuracy?: 1 | 2; preceptorComments?: 1 | 2 };
type MonitoringKind = 'evaluation' | 'missed' | 'technical_missed';
const criteria = [
  { key: 'assignmentQuality', title: 'Assignment justification', yes: 'Valid', no: 'Invalid' },
  { key: 'statisticsAccuracy', title: 'Statistics accuracy', yes: 'Accurate', no: 'Invalid' },
  { key: 'preceptorComments', title: 'Preceptor comments', yes: 'Justified', no: 'Unjustified' },
] as const;
const kinds: { value: MonitoringKind; label: string; detail: string }[] = [
  { value: 'evaluation', label: 'Completed evaluation', detail: 'Outside DutySync · up to 2 points' },
  { value: 'missed', label: 'Missed evaluation', detail: 'Monitoring count only' },
  { value: 'technical_missed', label: 'Technical missed', detail: 'Monitoring count only' },
];

export default function ManualPreceptorMonitoringForm({ month, onSaved }: { month: string; onSaved: () => void }) {
  const color = useAppearanceColor();
  const fg = color(colors.text, 'text'), muted = color(colors.mutedText, 'secondary'), accent = color('#6651C7', 'violet'), border = color('#E5E6F2', 'border');
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [mode, setMode] = useState<'linked' | 'external'>('linked');
  const [people, setPeople] = useState<OrienteeHubRecord[]>([]), [person, setPerson] = useState<OrienteeHubRecord | null>(null);
  const [records, setRecords] = useState<DailyClinicalProgressHistoryItem[]>([]), [record, setRecord] = useState<DailyClinicalProgressHistoryItem | null>(null);
  const [day, setDay] = useState(''), [verified, setVerified] = useState<Awaited<ReturnType<typeof previewExternalPreceptorMonitoring>> | null>(null);
  const [kind, setKind] = useState<MonitoringKind>('evaluation'), [confirmed, setConfirmed] = useState(false);
  const [ratings, setRatings] = useState<Ratings>({}), [note, setNote] = useState(''), [feedback, setFeedback] = useState('');
  const fieldStyle = { color: fg, borderColor: border, borderWidth: 1, padding: 12, borderRadius: 14, minHeight: 46 };
  const buttonStyle = { minHeight: 48, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 12, backgroundColor: '#6651C7' };
  const dateKey = `${month}-${day.padStart(2,'0')}`;
  const dateValid = /^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).getUTCDate() && dateKey <= new Date(Date.now()+3*3600000).toISOString().slice(0,10);
  const needsRatings = mode === 'linked' || kind === 'evaluation';
  const ready = !!person && (mode === 'linked' ? !!record : !!verified && (kind !== 'evaluation' || confirmed)) && !!note.trim() && (!needsRatings || (!!ratings.assignmentQuality && !!ratings.statisticsAccuracy && !!ratings.preceptorComments && (!Object.values(ratings).includes(1) || !!feedback.trim())));
  function resetReview() { setRecord(null); setVerified(null); setRatings({}); setNote(''); setFeedback(''); setConfirmed(false); setKind('evaluation'); setMessage(''); }
  function changeMode(next: 'linked' | 'external') { if (busy || next === mode) return; setMode(next); setPerson(null); setPeople([]); setRecords([]); setDay(''); resetReview(); }
  function friendlyError(error: any) { const code = String(error?.code || ''); if (code.includes('already-exists')) return 'This evaluation or date has already been monitored. No duplicate points were added.'; if (code.includes('failed-precondition')) return 'Check the clinical date and existing Daily evaluations. The verified Preceptor may be unavailable.'; if (code.includes('aborted')) return 'The assignment changed. Verify it again before saving.'; if (code.includes('permission-denied') || code.includes('unauthenticated')) return 'Education access is unavailable. Sign in again if needed.'; return 'Could not complete monitoring. Please try again.'; }
  async function search() {
    if (busy || query.trim().length < 2) return;
    setBusy(true); setPerson(null); setPeople([]); setRecords([]); resetReview();
    try { const result = await searchDailyClinicalProgressTrainees(query.trim()); setPeople(result.items || []); if (!result.items?.length) setMessage('No matching orientees.'); }
    catch { setMessage('Could not find orientees. Please try again.'); }
    finally { setBusy(false); }
  }
  async function selectPerson(next: OrienteeHubRecord) {
    if (busy) return;
    setPerson(next); setRecords([]); resetReview();
    if (mode === 'external') return;
    setBusy(true);
    try { const profile = await loadDailyClinicalProfile(next.directoryId); const eligible = profile.history.filter(r => r.dateKey.startsWith(month + '-') && r.status === 'finalized' && r.requiresTrainer && !!r.trainerName); setRecords(eligible); if (!eligible.length) setMessage('No completed Preceptor evaluations in this month.'); }
    catch { setMessage('Could not load completed evaluations. Please try again.'); }
    finally { setBusy(false); }
  }
  async function verifyDate() {
    if (busy || !person || !dateValid) return;
    setBusy(true); resetReview();
    try { setVerified(await previewExternalPreceptorMonitoring({ month, directoryId: person.directoryId, dateKey })); }
    catch (error) { setMessage(friendlyError(error)); }
    finally { setBusy(false); }
  }
  async function save() {
    if (busy || !person || !ready) return;
    const quality = needsRatings ? { assignmentQuality: ratings.assignmentQuality!, statisticsAccuracy: ratings.statisticsAccuracy!, preceptorComments: ratings.preceptorComments!, feedback: feedback.trim() } : undefined;
    setBusy(true); setMessage('');
    try {
      if (mode === 'linked' && record && quality) await saveManualPreceptorMonitoring({ month, directoryId: person.directoryId, recordId: record.id, manualNote: note.trim(), preceptorQuality: quality });
      else if (mode === 'external' && verified) await saveExternalPreceptorMonitoring({ month, directoryId: person.directoryId, dateKey, proof: verified.proof, monitoringKind: kind, manualNote: note.trim(), confirmedOutsideDutySync: confirmed, ...(quality ? { preceptorQuality: quality } : {}) });
      else return;
      resetReview(); setMessage('Monitoring saved. The monthly report has been refreshed.'); onSaved();
    } catch (error) { setMessage(friendlyError(error)); if (String((error as any)?.code || '').includes('aborted')) setVerified(null); }
    finally { setBusy(false); }
  }
  const row = (label: string, sub: string, selected: boolean, onPress: () => void) => <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected }} disabled={busy} onPress={onPress} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: selected ? accent : border, minHeight: 52, gap: 4 }}><Text style={{ color: fg, fontWeight: '800' }}>{label}</Text><Text style={{ color: muted, fontSize: 12 }}>{sub}</Text></TouchableOpacity>;
  const button = (label: string, enabled: boolean, onPress: () => void) => <TouchableOpacity accessibilityRole="button" disabled={busy || !enabled} onPress={onPress} style={[buttonStyle, { opacity: busy || !enabled ? .5 : 1 }]}><Text style={{ color: '#FFFFFF', fontWeight: '900' }}>{label}</Text></TouchableOpacity>;
  return <PremiumCard style={{ gap: 12 }}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} disabled={busy} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ fontSize: 18, color: fg, fontWeight: '900' }}>{open ? '−' : '+'} Manual monitoring & follow-up</Text><Text style={{ color: muted }}>Document a review or independent observation. Each clinical date counts once.</Text></TouchableOpacity>
    {open && <View style={{ gap: 12 }}>
      {row('Existing Daily evaluation', 'Review an eligible completed entry', mode === 'linked', () => changeMode('linked'))}
      {row('Independent monitoring', 'A completed external evaluation or a missed evaluation', mode === 'external', () => changeMode('external'))}
      <Text style={{ color: fg, fontSize: 15, fontWeight: '800' }}>Orientee · {month}</Text>
      <TextInput accessibilityLabel="Search orientee" value={query} onChangeText={v => { setQuery(v); setPerson(null); setPeople([]); setRecords([]); resetReview(); }} placeholder="Orientee name or ID" editable={!busy} style={fieldStyle} />
      {button('Search orientees', query.trim().length >= 2, () => void search())}
      {people.map(p => <View key={p.directoryId}>{row(p.displayName, `ID ${p.orienteeId}`, p.directoryId === person?.directoryId, () => void selectPerson(p))}</View>)}
      {mode === 'linked' && records.map(r => <View key={r.id}>{row(`${r.dateKey} · ${r.trainerName}`, r.areaLabel, r.id === record?.id, () => { resetReview(); setRecord(r); })}</View>)}
      {mode === 'external' && person && <View style={{ gap: 9 }}>
        <Text style={{ color: muted }}>Clinical date · {month}</Text><TextInput accessibilityLabel="Day of month" value={day} onChangeText={value => { setDay(value.replace(/[^0-9]/g,'').slice(0,2)); resetReview(); }} placeholder="Day (1–31)" keyboardType="number-pad" maxLength={2} editable={!busy} style={fieldStyle} />
        {button('Verify assigned Preceptor', dateValid, () => void verifyDate())}
        {verified && <View style={{ gap: 8 }}><Text style={{ color: accent, fontWeight: '900' }}>VERIFIED PRECEPTOR · {verified.dateKey}</Text><Text style={{ color: fg, fontSize: 18, fontWeight: '900' }}>{verified.preceptorName} · ID {verified.preceptorEmployeeId}</Text>
          {kinds.map(k => <View key={k.value}>{row(k.label,k.detail,kind === k.value,() => { setKind(k.value); setRatings({}); setFeedback(''); setConfirmed(false); })}</View>)}
          {kind === 'evaluation' && row(confirmed ? 'Confirmed · external evaluation' : 'Confirm external evaluation', 'This evaluation was completed outside DutySync and is not recorded in Daily Stat & Eval.', confirmed, () => setConfirmed(v => !v))}
          {kind !== 'evaluation' && <Text style={{ color: muted, lineHeight: 20 }}>This observation adds one monitoring count only. It does not add or deduct points or increase the evaluation total.</Text>}
        </View>}
      </View>}
      {(record || verified) && <View style={{ gap: 12 }}>
        <Text style={{ color: fg, fontWeight: '900', fontSize: 16 }}>Review · {record?.trainerName || verified?.preceptorName}</Text>
        {needsRatings && criteria.map(c => <View key={c.key} style={{ gap: 6 }}><Text style={{ color: fg, fontWeight: '700' }}>{c.title}</Text><View style={{ flexDirection: 'row', gap: 8 }}>{([2, 1] as const).map(value => <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: ratings[c.key] === value }} disabled={busy} onPress={() => setRatings(r => ({ ...r, [c.key]: value }))} style={{ flex: 1, borderRadius: 13, borderWidth: 1, borderColor: ratings[c.key] === value ? accent : border, minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: ratings[c.key] === value ? '#6651C7' : 'transparent' }}><Text style={{ color: ratings[c.key] === value ? '#FFFFFF' : fg, fontWeight: '800' }}>{value === 2 ? c.yes : c.no}</Text></TouchableOpacity>)}</View></View>)}
        <TextInput accessibilityLabel="Monitoring note" placeholder="Monitoring note (required)" value={note} onChangeText={setNote} maxLength={500} multiline editable={!busy} style={[fieldStyle,{ minHeight: 85 }]} />
        {needsRatings && <TextInput accessibilityLabel="Improvement feedback" placeholder={Object.values(ratings).includes(1) ? 'Improvement feedback (required)' : 'Improvement feedback (optional)'} value={feedback} onChangeText={setFeedback} maxLength={500} multiline editable={!busy} style={[fieldStyle,{ minHeight: 70 }]} />}
        {button('Save monitoring', ready, () => void save())}
      </View>}
      {busy && <ActivityIndicator color={accent} />}
      {!!message && <Text accessibilityLiveRegion="polite" style={{ color: fg, lineHeight: 19 }}>{message}</Text>}
    </View>}
  </PremiumCard>;
}
