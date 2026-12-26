import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Modal,
  SafeAreaView,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

import { loadEmployeesOnce, Employee } from '../useEmployees';
import { colors } from '../theme';
import { dedupeEducationalPeople, educationalPerson } from './educationalActivityDomain';
import { EducationalPerson } from './educationalActivityTypes';
import { EducationalButton, useEducationalStyles } from './EducationalActivitiesUI';
import { getDemoEmployees, isDemoUser } from '../demoData';

let educationalEmployeeCache: { expiresAt: number; rows: Employee[] } | null = null;
let educationalEmployeeLoad: Promise<Employee[]> | null = null;

export async function loadEducationalPeoplePickerEmployees(user?: any): Promise<Employee[]> {
  if (isDemoUser(user)) return getDemoEmployees() as Employee[];
  if (educationalEmployeeCache && educationalEmployeeCache.expiresAt > Date.now()) {
    return educationalEmployeeCache.rows;
  }
  if (educationalEmployeeLoad) return educationalEmployeeLoad;
  educationalEmployeeLoad = loadEmployeesOnce(true, 500)
    .then((rows) => {
      educationalEmployeeCache = { rows, expiresAt: Date.now() + 5 * 60 * 1000 };
      return rows;
    })
    .finally(() => {
      educationalEmployeeLoad = null;
    });
  return educationalEmployeeLoad;
}

export default function EducationalPeoplePicker({
  visible,
  title,
  selected,
  single = false,
  user,
  onClose,
  onChange,
}: {
  visible: boolean;
  title: string;
  selected: EducationalPerson[];
  single?: boolean;
  user?: any;
  onClose: () => void;
  onChange: (people: EducationalPerson[]) => void;
}) {
  const educationalStyles = useEducationalStyles();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!visible || employees.length) return;
    setLoading(true);
    loadEducationalPeoplePickerEmployees(user)
      .then(setEmployees)
      .finally(() => setLoading(false));
  }, [employees.length, user, visible]);

  const selectedIds = useMemo(() => new Set(selected.map((item) => item.employeeIdNormalized)), [selected]);
  const results = useMemo(() => {
    const value = search.trim().toLowerCase();
    if (!value) return employees.slice(0, 80);
    return employees.filter((employee) =>
      String(employee.fullName || employee.employeeName || '').toLowerCase().includes(value)
      || String(employee.employeeId || '').toLowerCase().includes(value),
    ).slice(0, 80);
  }, [employees, search]);

  function toggle(employee: Employee) {
    const person = educationalPerson({
      employeeDocumentId: employee.id,
      employeeId: employee.employeeId,
      fullName: employee.fullName || employee.employeeName,
      role: employee.role,
    });
    onChange(selectedIds.has(person.employeeIdNormalized)
      ? selected.filter((item) => item.employeeIdNormalized !== person.employeeIdNormalized)
      : single
        ? [person]
        : dedupeEducationalPeople([...selected, person]));
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={educationalStyles.screen}>
        <View style={{ padding: 18, flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
            <Text style={[educationalStyles.sectionTitle, { flex: 1, margin: 0 }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
              <Ionicons name="close" size={26} color={colors.text} />
            </TouchableOpacity>
          </View>
          <TextInput
            style={educationalStyles.input}
            value={search}
            onChangeText={setSearch}
            placeholder="Search name or Employee ID"
            placeholderTextColor={colors.mutedText}
          />
          {loading ? <ActivityIndicator color={colors.coral} /> : (
            <ScrollView>
              {results.map((employee) => {
                const person = educationalPerson({
                  employeeDocumentId: employee.id,
                  employeeId: employee.employeeId,
                  fullName: employee.fullName,
                  role: employee.role,
                });
                const active = selectedIds.has(person.employeeIdNormalized);
                return (
                  <TouchableOpacity
                    key={employee.id}
                    style={educationalStyles.selectedRow}
                    onPress={() => toggle(employee)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name={active ? 'checkbox' : 'square-outline'} size={22} color={active ? colors.coral : colors.mutedText} />
                    <View style={{ flex: 1 }}>
                      <Text style={educationalStyles.selectedName}>{employee.fullName || employee.employeeName}</Text>
                      <Text style={educationalStyles.selectedId}>{String(employee.employeeId || '')}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
          <EducationalButton title="Done" onPress={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
