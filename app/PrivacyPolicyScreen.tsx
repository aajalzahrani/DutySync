import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadow } from './theme';
import { PremiumCard, ui } from './DutySyncUI';

export default function PrivacyPolicyScreen({ navigation }: any) {
  return (
    <SafeAreaView style={ui.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={ui.scroll}>
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
          <View><Text style={s.title}>Privacy Policy</Text><Text style={s.sub}>DutySync privacy information</Text></View>
        </View>
        <PremiumCard><Text style={s.cardTitle}>DutySync</Text><Text style={s.text}>This page uses the new DutySync premium design system. The functional content can be connected to the existing Firebase logic without changing the visual identity.</Text></PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({ header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 }, backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, title: { color: colors.text, fontSize: 26, fontWeight: '900' }, sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 }, cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' }, text: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 21, marginTop: 8 } });
