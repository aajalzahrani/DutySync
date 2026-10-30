import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import { PremiumCard, useDutySyncUI } from './DutySyncUI';

export default function VacationApprovalsScreen({ navigation }: any) {
  const ui = useDutySyncUI();
  return (
<SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={ui.scroll}>
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
          <View><Text style={s.title}>Vacation Approvals</Text><Text style={s.sub}></Text></View>
        </View>
        <PremiumCard><Text style={s.cardTitle}>DutySync</Text><Text style={s.text}></Text></PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({ header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 }, backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, title: { color: colors.text, fontSize: 26, fontWeight: '900' }, sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 }, cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' }, text: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 21, marginTop: 8 } });
