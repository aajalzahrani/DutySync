import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';

export function AttendanceStationGraphic({ compact = false }: { compact?: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.station, compact && styles.stationCompact]} accessibilityElementsHidden>
      <View style={styles.stationHaloA} />
      <View style={styles.stationHaloB} />
      <View style={styles.stationTrack} />
      <View style={[styles.stationNode, styles.stationNodeLeft]}>
        <Ionicons name="person-outline" size={compact ? 14 : 17} color="#D8E9FB" />
      </View>
      <View style={[styles.stationNode, styles.stationNodeCenter]}>
        <Ionicons name="qr-code-outline" size={compact ? 19 : 23} color="#FFFFFF" />
      </View>
      <View style={[styles.stationNode, styles.stationNodeRight]}>
        <Ionicons name="checkmark" size={compact ? 15 : 18} color="#FFFFFF" />
      </View>
      <View style={styles.stationPulseOne} />
      <View style={styles.stationPulseTwo} />
      <View style={styles.stationBadge}>
        <View style={styles.stationLiveDot} />
        <Text style={styles.stationBadgeText}>LIVE</Text>
      </View>
    </View>
  );
}

export function AttendanceControlGraphic() {
  return (
    <View pointerEvents="none" style={styles.control} accessibilityElementsHidden>
      <View style={styles.controlOrb} />
      <View style={styles.controlPanel}>
        <View style={styles.controlTopRow}>
          <View style={styles.controlMiniIcon}><Ionicons name="people-outline" size={13} color="#DCE9FA" /></View>
          <View style={styles.controlLineWide} />
        </View>
        <View style={styles.controlBars}>
          {[18, 31, 24, 40, 28].map((height, index) => (
            <View key={index} style={styles.controlBarSlot}>
              <View
                style={[
                  styles.controlBar,
                  { height, backgroundColor: index === 3 ? colors.coral : index === 4 ? '#65AF82' : 'rgba(110,159,229,0.52)' },
                ]}
              />
            </View>
          ))}
        </View>
        <View style={styles.controlFooter}>
          <View style={styles.controlFooterLine} />
          <View style={styles.controlCheck}><Ionicons name="checkmark" size={11} color="#FFFFFF" /></View>
        </View>
      </View>
      <View style={styles.controlClock}>
        <Ionicons name="time-outline" size={20} color="#FFFFFF" />
      </View>
    </View>
  );
}

export function AttendanceQrSignalGraphic({ tone = 'coral' }: { tone?: 'coral' | 'sage' }) {
  const accent = tone === 'sage' ? '#65AF82' : colors.coral;
  return (
    <View pointerEvents="none" style={styles.qrSignal} accessibilityElementsHidden>
      <View style={[styles.qrRing, styles.qrRingLarge, { borderColor: `${accent}55` }]} />
      <View style={[styles.qrRing, styles.qrRingSmall, { borderColor: `${accent}88` }]} />
      <View style={[styles.qrCore, { backgroundColor: accent }]}>
        <Ionicons name="qr-code-outline" size={24} color="#FFFFFF" />
      </View>
      <View style={[styles.qrSpark, styles.qrSparkA, { backgroundColor: accent }]} />
      <View style={[styles.qrSpark, styles.qrSparkB, { backgroundColor: accent }]} />
      <View style={[styles.qrSpark, styles.qrSparkC, { backgroundColor: accent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  station: { width: 152, height: 118, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  stationCompact: { width: 118, height: 94, transform: [{ scale: 0.92 }] },
  stationHaloA: { position: 'absolute', width: 118, height: 118, borderRadius: 59, backgroundColor: 'rgba(110,159,229,0.10)', right: 2, top: 0 },
  stationHaloB: { position: 'absolute', width: 68, height: 68, borderRadius: 34, backgroundColor: 'rgba(255,111,97,0.10)', left: 4, bottom: 1 },
  stationTrack: { position: 'absolute', left: 27, right: 27, top: 58, height: 2, backgroundColor: 'rgba(220,233,250,0.28)' },
  stationNode: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  stationNodeLeft: { left: 14, top: 43, width: 34, height: 34, borderRadius: 13, backgroundColor: 'rgba(78,121,189,0.42)' },
  stationNodeCenter: { left: '50%', top: 35, width: 50, height: 50, borderRadius: 18, marginLeft: -25, backgroundColor: colors.coral },
  stationNodeRight: { right: 14, top: 43, width: 34, height: 34, borderRadius: 13, backgroundColor: '#3C9B73' },
  stationPulseOne: { position: 'absolute', left: '50%', top: 28, width: 64, height: 64, borderRadius: 32, marginLeft: -32, borderWidth: 1, borderColor: 'rgba(255,111,97,0.26)' },
  stationPulseTwo: { position: 'absolute', left: '50%', top: 20, width: 80, height: 80, borderRadius: 40, marginLeft: -40, borderWidth: 1, borderColor: 'rgba(255,111,97,0.12)' },
  stationBadge: { position: 'absolute', right: 7, top: 7, minHeight: 24, borderRadius: 999, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(4,20,42,0.38)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  stationLiveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70D59B' },
  stationBadgeText: { color: '#C9F5DA', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.6 },

  control: { width: 156, height: 118, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  controlOrb: { position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(157,141,234,0.10)', right: 2, top: 0 },
  controlPanel: { width: 118, height: 88, borderRadius: 18, padding: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', transform: [{ rotate: '-2deg' }] },
  controlTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  controlMiniIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(110,159,229,0.18)' },
  controlLineWide: { height: 5, borderRadius: 4, flex: 1, backgroundColor: 'rgba(220,233,250,0.18)' },
  controlBars: { height: 42, marginTop: 4, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  controlBarSlot: { flex: 1, height: 42, justifyContent: 'flex-end', alignItems: 'center' },
  controlBar: { width: 9, borderRadius: 4 },
  controlFooter: { marginTop: 5, flexDirection: 'row', alignItems: 'center', gap: 6 },
  controlFooterLine: { flex: 1, height: 4, borderRadius: 4, backgroundColor: 'rgba(220,233,250,0.16)' },
  controlCheck: { width: 20, height: 20, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#3C9B73' },
  controlClock: { position: 'absolute', right: 4, bottom: 3, width: 42, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 3, borderColor: '#0B274A' },

  qrSignal: { width: 108, height: 108, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  qrRing: { position: 'absolute', borderWidth: 1 },
  qrRingLarge: { width: 100, height: 100, borderRadius: 50 },
  qrRingSmall: { width: 76, height: 76, borderRadius: 38 },
  qrCore: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.20)' },
  qrSpark: { position: 'absolute', width: 7, height: 7, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  qrSparkA: { right: 10, top: 22 },
  qrSparkB: { left: 9, bottom: 22 },
  qrSparkC: { right: 20, bottom: 7 },
});
