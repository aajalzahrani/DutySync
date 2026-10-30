import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from './icons/DutySyncIonicons';
import { colors } from './theme';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import {
  SWAP_OPERATION_REASON_OPTIONS,
  type SwapOperationReasonCode,
} from './swapDecisionService';
import { swapSuggestedOperationRejectionReasonCode } from './swapReviewReason';

type Props = {
  swap: any;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (code: SwapOperationReasonCode, note: string) => void;
  compact?: boolean;
};

export default function SwapRejectionReasonPanel({ swap, busy = false, onCancel, onSubmit, compact = false }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapReason);
  const s = appearance.styles;
  const suggestedCode = swapSuggestedOperationRejectionReasonCode(swap) as SwapOperationReasonCode | '';
  const [selectedCode, setSelectedCode] = useState<SwapOperationReasonCode | ''>(suggestedCode);
  const [note, setNote] = useState('');
  const selected = SWAP_OPERATION_REASON_OPTIONS.find((option) => option.code === selectedCode) || null;
  const suggested = SWAP_OPERATION_REASON_OPTIONS.find((option) => option.code === suggestedCode) || null;
  const cleanNote = note.trim();
  const requiresNote = selectedCode === 'other';
  const canSubmit = Boolean(selectedCode) && (!requiresNote || Boolean(cleanNote)) && !busy;

  return (
    <View style={[s.shell, compact && s.shellCompact]}>
      <View style={s.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.eyebrow}>REJECTION REASON</Text>
          <Text style={s.title}>Make the decision clear</Text>
          <Text style={s.subtitle}>Choose the reason that best explains this decision.</Text>
        </View>
        <TouchableOpacity onPress={onCancel} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityLabel="Close rejection reason">
          <Ionicons name="close" size={18} color={appearance.color(requestExperienceColors.mutedText, 'secondary')} />
        </TouchableOpacity>
      </View>

      {!!suggested && (
        <TouchableOpacity
          disabled={busy}
          style={[s.suggested, selectedCode === suggested.code && s.suggestedSelected]}
          onPress={() => setSelectedCode(suggested.code)}
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedCode === suggested.code }}
        >
          <View style={s.suggestedIcon}><Ionicons name="sparkles" size={16} color={appearance.color(colors.purple, 'info')} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={s.suggestedTop}>
              <Text style={s.suggestedEyebrow}>SUGGESTED</Text>
              <View style={s.suggestedBadge}><Text style={s.suggestedBadgeText}>DutySync</Text></View>
            </View>
            <Text style={s.suggestedTitle}>{suggested.label}</Text>
            <Text style={s.suggestedCopy}>{operationReasonSuggestionCopy(suggested.code)}</Text>
          </View>
          <Ionicons name={selectedCode === suggested.code ? 'checkmark-circle' : 'ellipse-outline'} size={21} color={selectedCode === suggested.code ? appearance.color(colors.purple, 'info') : appearance.color(requestExperienceColors.mutedText, 'secondary')} />
        </TouchableOpacity>
      )}

      <Text style={s.sectionLabel}>{suggested ? 'OTHER REASONS' : 'CHOOSE A REASON'}</Text>
      <View style={s.chips}>
        {SWAP_OPERATION_REASON_OPTIONS.filter((option) => option.code !== suggestedCode).map((option) => {
          const active = selectedCode === option.code;
          return (
            <TouchableOpacity
              key={option.code}
              disabled={busy}
              style={[s.chip, active && s.chipActive]}
              onPress={() => setSelectedCode(option.code)}
              activeOpacity={0.84}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Ionicons name={option.icon as any} size={14} color={active ? '#fff' : appearance.color(colors.navy, 'text')} />
              <Text style={[s.chipText, active && s.chipTextActive]}>{option.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {!!selected && (
        <View style={s.noteCard}>
          <View style={s.noteHeader}>
            <View style={s.noteTitleRow}><Ionicons name="create-outline" size={15} color={appearance.color(colors.navy, 'text')} /><Text style={s.noteTitle}>{requiresNote ? 'Add the reason' : 'Add a note'}</Text></View>
            <Text style={s.noteCounter}>{note.length}/280</Text>
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={280}
            multiline
            placeholder={requiresNote ? 'Tell the request participants why this swap cannot be approved…' : 'Optional — add a helpful explanation for the request participants…'}
            placeholderTextColor={appearance.color(requestExperienceColors.mutedText, 'secondary')}
            style={s.noteInput}
            textAlignVertical="top"
          />
          <View style={s.visibilityRow}><Ionicons name="eye-outline" size={13} color={appearance.color(requestExperienceColors.mutedText, 'secondary')} /><Text style={s.visibilityText}>Shared with the request participants</Text></View>
        </View>
      )}

      <View style={s.actions}>
        <TouchableOpacity disabled={busy} style={s.cancel} onPress={onCancel} activeOpacity={0.84}>
          <Text style={s.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity disabled={!canSubmit} style={[s.reject, !canSubmit && s.rejectDisabled]} onPress={() => selectedCode && onSubmit(selectedCode, cleanNote)} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ disabled: !canSubmit }}>
          <LinearGradient colors={canSubmit ? ['#C7525A', '#A93E49'] : ['#C9C9C9', '#B9B9B9']} style={s.rejectGradient}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="close-circle-outline" size={16} color="#fff" />}
            <Text style={s.rejectText}>Reject Request</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function operationReasonSuggestionCopy(code: SwapOperationReasonCode) {
  const copy: Record<SwapOperationReasonCode, string> = {
    personnel_file: 'A Personnel File requirement is preventing approval.',
    work_rest: 'The final shift sequence needs a safer work & rest pattern.',
    coverage: 'The latest coverage check does not support this exchange.',
    schedule_conflict: 'The latest schedule no longer supports this exchange.',
    eligibility: 'A participant is not currently eligible for this exchange.',
    timing: 'The request is inside the allowed timing or cutoff window.',
    staffing: 'Current staffing needs do not support this exchange.',
    policy: 'A policy requirement prevents approval.',
    other: 'Add a clear note so everyone understands the decision.',
  };
  return copy[code];
}

const baseReviewedStyles = StyleSheet.create({
  shell: { marginTop: 9, backgroundColor: colors.cream, borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 13, overflow: 'hidden' },
  shellCompact: { marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  eyebrow: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  title: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 },
  subtitle: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  suggested: { marginTop: 11, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 16, backgroundColor: '#FBF9FF', borderWidth: 1.5, borderColor: 'rgba(102,76,184,0.18)', padding: 11 },
  suggestedSelected: { borderColor: colors.purple, backgroundColor: colors.purpleSoft },
  suggestedIcon: { width: 32, height: 32, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  suggestedTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suggestedEyebrow: { color: colors.purple, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  suggestedBadge: { borderRadius: 7, backgroundColor: '#fff', paddingHorizontal: 6, paddingVertical: 2 },
  suggestedBadgeText: { color: colors.purple, fontSize: 10, fontWeight: '900' },
  suggestedTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 2 },
  suggestedCopy: { color: requestExperienceColors.mutedText, fontSize: 11, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  sectionLabel: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.7, marginTop: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 36, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.navy, fontSize: 11.2, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  noteCard: { marginTop: 11, borderRadius: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 10 },
  noteHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  noteTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  noteTitle: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  noteCounter: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800' },
  noteInput: { minHeight: 72, color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700', paddingHorizontal: 0, paddingTop: 8, paddingBottom: 4 },
  visibilityRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  visibilityText: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 11 },
  cancel: { minHeight: 42, paddingHorizontal: 15, borderRadius: 13, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  reject: { flex: 1, minHeight: 42, borderRadius: 13, overflow: 'hidden' },
  rejectDisabled: { opacity: 0.66 },
  rejectGradient: { minHeight: 42, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  rejectText: { color: '#fff', fontSize: 12, fontWeight: '900' },
});
