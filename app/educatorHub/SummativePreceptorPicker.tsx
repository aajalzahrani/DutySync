import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import { ActivityIndicator, Keyboard, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import type { EducatorDutyStaffOption } from './educatorHubTypes';
import { searchSummativePreceptors } from './summativeService';
import type { SummativePreceptorOption } from './summativeTypes';

type PickerOption = SummativePreceptorOption & { source: 'duty' | 'directory' };

type Props = {
  visible: boolean;
  localCandidates: EducatorDutyStaffOption[];
  selectedEmployeeId: string;
  onClose: () => void;
  onSelect: (item: SummativePreceptorOption) => void;
};

function localOption(item: EducatorDutyStaffOption): PickerOption {
  return {
    employeeDocumentId: '',
    employeeId: String(item.employeeId || ''),
    displayName: String(item.displayName || item.employeeId || 'Staff'),
    email: String(item.email || ''),
    role: '',
    source: 'duty',
  };
}

function normalized(value: unknown) { return String(value || '').trim().toLowerCase(); }

export default function SummativePreceptorPicker({ visible, localCandidates, selectedEmployeeId, onClose, onSelect }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativePreceptorPicker);
  const s = appearance.styles;
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<PickerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  const local = useMemo(() => {
    const term = normalized(query);
    return localCandidates
      .map(localOption)
      .filter((item) => !term || `${item.displayName} ${item.employeeId} ${item.email}`.toLowerCase().includes(term));
  }, [localCandidates, query]);

  const combined = useMemo(() => {
    const seen = new Set<string>();
    const rows: PickerOption[] = [];
    for (const item of [...local, ...remote]) {
      const key = normalized(item.employeeId) || normalized(item.employeeDocumentId);
      if (!key || seen.has(key)) continue;
      seen.add(key); rows.push(item);
    }
    return rows;
  }, [local, remote]);

  async function runDirectorySearch() {
    const text = query.trim();
    if (text.length < 2 || searching) return;
    Keyboard.dismiss(); setSearching(true); setError('');
    try {
      const items = await searchSummativePreceptors(text);
      setRemote((items || []).map((item) => ({ ...item, source: 'directory' as const })));
    } catch (searchError: any) {
      setRemote([]); setError('Search is unavailable right now. Please try again.');
    } finally { setSearching(false); }
  }

  function choose(item: PickerOption) {
    onSelect(item); setQuery(''); setRemote([]); setError(''); onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <SafeAreaView edges={['top', 'bottom']} style={s.safe}>
          <View style={s.sheet}>
            <View style={s.handle} />
            <View style={s.head}>
              <View><Text style={s.kicker}>PRECEPTOR</Text><Text style={s.title}>Select Staff</Text></View>
              <TouchableOpacity onPress={onClose} style={s.close} accessibilityRole="button" accessibilityLabel="Close preceptor picker"><Ionicons name="close" size={20} color={appearance.color(colors.navy, 'text')} /></TouchableOpacity>
            </View>

            <View style={s.searchShell}>
              <Ionicons name="search" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
              <TextInput
                value={query}
                onChangeText={(value) => { setQuery(value); setRemote([]); setError(''); }}
                placeholder="Search name or employee ID"
                placeholderTextColor={appearance.color(colors.mutedText, 'secondary')}
                style={s.input}
                returnKeyType="search"
                onSubmitEditing={() => void runDirectorySearch()}
              />
              <TouchableOpacity disabled={query.trim().length < 2 || searching} onPress={() => void runDirectorySearch()} style={[s.searchButton, (query.trim().length < 2 || searching) && s.searchButtonOff]} accessibilityRole="button">
                {searching ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={s.searchButtonText}>Search Staff</Text>}
              </TouchableOpacity>
            </View>
            <Text style={s.localMeta}>ON-DUTY MATCHES · LOCAL FILTER</Text>
            {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={16} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.list}>
              {combined.map((item) => {
                const selected = normalized(item.employeeId) === normalized(selectedEmployeeId);
                return (
                  <TouchableOpacity key={`${item.source}:${item.employeeDocumentId || item.employeeId}`} style={[s.row, selected && s.rowOn]} onPress={() => choose(item)} activeOpacity={0.84} accessibilityRole="button">
                    <View style={[s.avatar, item.source === 'directory' && s.avatarDirectory]}><Text style={s.avatarText}>{String(item.displayName || 'S').slice(0, 1).toUpperCase()}</Text></View>
                    <View style={s.rowCopy}><Text numberOfLines={1} style={s.name}>{item.displayName}</Text><Text numberOfLines={1} style={s.meta}>{[item.employeeId && `ID ${item.employeeId}`, item.source === 'duty' ? 'On duty' : 'Staff directory'].filter(Boolean).join(' · ')}</Text></View>
                    {selected ? <Ionicons name="checkmark-circle" size={21} color={appearance.color(colors.sage, 'success')} /> : <Ionicons name="chevron-forward" size={17} color={appearance.color(colors.mutedText, 'secondary')} />}
                  </TouchableOpacity>
                );
              })}
              {!combined.length && <View style={s.empty}><Ionicons name="people-outline" size={25} color={appearance.color(colors.mutedText, 'secondary')} /><Text style={s.emptyText}>{query.trim() ? 'No local match. Use Search Staff.' : 'No on-duty matches.'}</Text></View>}
            </ScrollView>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const baseReviewedStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4,15,31,0.54)', justifyContent: 'flex-end' }, safe: { maxHeight: '92%', width: '100%', justifyContent: 'flex-end' }, sheet: { maxHeight: '100%', backgroundColor: '#FBFAF8', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 16, paddingTop: 9, paddingBottom: 8, shadowColor: '#061B35', shadowOffset: { width: 0, height: -12 }, shadowOpacity: 0.16, shadowRadius: 28, elevation: 16 },
  handle: { width: 42, height: 5, borderRadius: 4, backgroundColor: '#D8D5D1', alignSelf: 'center', marginBottom: 12 }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }, kicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 1 }, title: { color: colors.navy, fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 2 }, close: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  searchShell: { minHeight: 56, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 13, paddingRight: 7 }, input: { flex: 1, minWidth: 0, minHeight: 50, color: colors.text, fontSize: 14, fontWeight: '800' }, searchButton: { minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', minWidth: 92 }, searchButtonOff: { opacity: 0.36 }, searchButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' }, localMeta: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.8, marginTop: 10, marginLeft: 3 },
  error: { minHeight: 40, borderRadius: 14, backgroundColor: '#FFF0EE', marginTop: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, errorText: { flex: 1, color: '#A8433B', fontSize: 11.5, fontWeight: '800' }, list: { paddingTop: 9, paddingBottom: 16, gap: 7 }, row: { minHeight: 68, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 9 }, rowOn: { borderColor: '#B9AEDF', backgroundColor: '#FBF9FF' }, avatar: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#EAF6EF', alignItems: 'center', justifyContent: 'center' }, avatarDirectory: { backgroundColor: '#F0EDFF' }, avatarText: { color: colors.navy, fontSize: 16, fontWeight: '900' }, rowCopy: { flex: 1, minWidth: 0 }, name: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900' }, meta: { color: colors.mutedText, fontSize: 11, lineHeight: 15, fontWeight: '700', marginTop: 3 }, empty: { minHeight: 125, alignItems: 'center', justifyContent: 'center', gap: 9 }, emptyText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
});
