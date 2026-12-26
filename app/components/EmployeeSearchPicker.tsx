import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useScreenAppearance } from '../appearance/premiumScreenAppearance';
import { premiumScreenSlots } from '../appearance/premiumScreenSlots';
import React, { useMemo, useState } from 'react';
import { TextInput } from './AppearanceTextInput';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadow } from '../theme';

type PickerProps = {
  visible?: boolean;
  onClose?: () => void;
  employees?: any[];
  data?: any[];
  options?: any[];
  value?: any;
  selectedEmployee?: any;
  selected?: any;
  excludeEmployeeId?: string;
  excludeId?: string;
  placeholder?: string;
  title?: string;
  onSelect?: (employee: any) => void;
  onChange?: (employee: any) => void;
  onPick?: (employee: any) => void;
};

function getName(item: any) {
  return String(item?.fullName || item?.employeeName || item?.name || item?.displayName || '').trim();
}

function getEmployeeId(item: any) {
  return String(item?.employeeId || item?.id || '').trim();
}

function getRole(item: any) {
  return String(item?.role || 'employee').replace(/_/g, ' ');
}

function initialOf(name: string) {
  return (name || 'E').trim().charAt(0).toUpperCase() || 'E';
}

export default function EmployeeSearchPicker(props: PickerProps) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/components/EmployeeSearchPicker.tsx']);
  const insets = useSafeAreaInsets();
  const controlled = typeof props.visible === 'boolean';
  const [internalVisible, setInternalVisible] = useState(false);
  const [query, setQuery] = useState('');

  const visible = controlled ? !!props.visible : internalVisible;
  const employees = props.employees || props.data || props.options || [];
  const selected = props.selectedEmployee || props.selected || props.value;
  const selectedName = getName(selected);
  const exclude = String(props.excludeEmployeeId || props.excludeId || '').trim();
  const term = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (term.length < 2) return [];
    return employees
      .filter((item) => {
        const name = getName(item).toLowerCase();
        const employeeId = getEmployeeId(item);
        if (!name) return false;
        if (exclude && employeeId === exclude) return false;
        return name.includes(term);
      })
      .sort((a, b) => getName(a).localeCompare(getName(b), 'en'))
      .slice(0, 25);
  }, [employees, exclude, term]);

  function close() {
    setQuery('');
    if (controlled) props.onClose?.();
    else setInternalVisible(false);
  }

  function pick(item: any) {
    props.onSelect?.(item);
    props.onChange?.(item);
    props.onPick?.(item);
    close();
  }

  const trigger = !controlled ? (
    <TouchableOpacity style={s.trigger} activeOpacity={0.86} onPress={() => setInternalVisible(true)}>
      <View style={s.triggerIcon}>
        <Ionicons name="search-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.triggerLabel}>{props.title || 'Employee'}</Text>
        <Text style={[s.triggerValue, !selectedName && s.placeholderText]}>
          {selectedName || props.placeholder || 'Search by employee name'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={appearanceColor(colors.mutedText, 'secondary')} />
    </TouchableOpacity>
  ) : null;

  return (
    <>
      {trigger}
      <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
        <Pressable style={s.backdrop} onPress={close} accessible={false} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.sheetWrap, { paddingTop: insets.top + 8 }]}>
          <View style={[s.sheet, { paddingBottom: Math.max(16, insets.bottom + 14) }]}>
            <View style={s.handle} />
            <View style={s.head}>
              <View>
                <Text style={s.title}>{props.title || 'Select Employee'}</Text>
                <Text style={s.sub}>Search by employee name only</Text>
              </View>
              <TouchableOpacity
                style={s.closeBtn}
                onPress={close}
                accessibilityRole="button"
                accessibilityLabel="Close employee selector"
              >
                <Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')} />
              </TouchableOpacity>
            </View>

            <View style={s.searchBox}>
              <Ionicons name="search-outline" size={19} color={appearanceColor(colors.coral, 'accent')} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={props.placeholder || 'Type at least 2 letters of the employee name'}
                placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                style={s.input}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="search"
              />
            </View>

            <Text style={s.countText}>
              {term.length < 2 ? 'Start typing the employee name. No full list is loaded.' : `${filtered.length} matching result${filtered.length === 1 ? '' : 's'}`}
            </Text>

            <FlatList
              data={filtered}
              keyExtractor={(item, index) => `${getEmployeeId(item) || getName(item)}_${index}`}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={filtered.length ? s.list : s.emptyWrap}
              ListEmptyComponent={
                <Text style={s.emptyText}>
                  {term.length < 2 ? 'Type 2 or more letters to search.' : 'No employee found with this name.'}
                </Text>
              }
              renderItem={({ item }) => {
                const name = getName(item);
                const employeeId = getEmployeeId(item);
                return (
                  <TouchableOpacity style={s.row} activeOpacity={0.86} onPress={() => pick(item)}>
                    <View style={s.avatar}><Text style={s.avatarText}>{initialOf(name)}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{name || 'Unnamed Employee'}</Text>
                      <Text style={s.meta}>#{employeeId || 'No ID'}</Text>
                    </View>
                    <View style={s.rolePill}><Text style={s.roleText}>{getRole(item)}</Text></View>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const baseScreenStyles = StyleSheet.create({
  trigger: {
    minHeight: 64,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...shadow.soft,
  },
  triggerIcon: {
    width: 42,
    height: 42,
    borderRadius: 16,
    backgroundColor: colors.coralSoft || 'rgba(255,123,92,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  triggerValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 3 },
  placeholderText: { color: colors.mutedText },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,27,53,0.42)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '82%',
    minHeight: '48%',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    backgroundColor: colors.background || '#FFF8EF',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 26 : 16,
  },
  handle: { alignSelf: 'center', width: 46, height: 5, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.18)', marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 2 },
  closeBtn: { width: 42, height: 42, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  searchBox: {
    minHeight: 58,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
    ...shadow.soft,
  },
  input: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800', paddingVertical: 10 },
  countText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 12, marginBottom: 6 },
  list: { paddingBottom: 20 },
  emptyWrap: { minHeight: 150, justifyContent: 'center', alignItems: 'center' },
  emptyText: { color: colors.mutedText, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  row: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder || 'rgba(16,33,61,0.08)',
    padding: 13,
    marginVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...shadow.soft,
  },
  avatar: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.navy || '#08213F', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  name: { color: colors.text, fontSize: 15, fontWeight: '900' },
  meta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  rolePill: { borderRadius: 999, backgroundColor: colors.coralSoft || 'rgba(255,123,92,0.12)', paddingHorizontal: 10, paddingVertical: 6 },
  roleText: { color: colors.coral || '#FF6B5A', fontSize: 11, fontWeight: '900', textTransform: 'capitalize' },
});
const s = baseScreenStyles;
