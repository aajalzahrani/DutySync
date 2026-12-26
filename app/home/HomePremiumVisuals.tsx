import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

export function HomeShiftRhythmGraphic({
  night = false,
  startTime,
  endTime,
}: {
  night?: boolean;
  startTime?: string;
  endTime?: string;
}) {
  return (
    <View pointerEvents="none" style={styles.shiftGraphic} accessibilityElementsHidden>
      <View style={styles.skyRow}>
        <View style={styles.skyIcon}>
          <Ionicons name="sunny" size={17} color="#FFD45D" />
        </View>
        <View style={styles.skyDash} />
        <View style={[styles.skyIcon, styles.skyIconNight]}>
          <Ionicons name="moon" size={17} color="#A99BFF" />
        </View>
      </View>

      <View style={styles.ribbonStage}>
        <View style={[styles.ribbonSide, styles.ribbonSideLeft]} />
        <View style={styles.ribbonActive}>
          <Text style={styles.ribbonActiveText}>Your shift</Text>
        </View>
        <View style={[styles.ribbonSide, styles.ribbonSideRight]} />
        <View style={[styles.ribbonMarker, styles.ribbonMarkerLeft]}>
          <View style={styles.ribbonMarkerDot} />
          <Text style={styles.ribbonTime}>{startTime || (night ? '19:00' : '07:00')}</Text>
        </View>
        <View style={[styles.ribbonMarker, styles.ribbonMarkerRight]}>
          <View style={styles.ribbonMarkerDot} />
          <Text style={styles.ribbonTime}>{endTime || (night ? '07:00' : '19:00')}</Text>
        </View>
      </View>

      <View style={styles.hospitalScene}>
        <View style={styles.ambulance}>
          <Ionicons name="car-outline" size={18} color="rgba(208,228,255,0.54)" />
        </View>
        <View style={styles.hospitalWingSmall} />
        <View style={styles.hospitalMain}>
          <Ionicons name="medical" size={15} color="rgba(208,228,255,0.63)" />
          <View style={styles.hospitalDoor} />
        </View>
        <View style={styles.hospitalWing} />
        <Ionicons name="leaf-outline" size={15} color="rgba(208,228,255,0.42)" />
        <Ionicons name="leaf-outline" size={12} color="rgba(208,228,255,0.30)" />
      </View>
    </View>
  );
}

export function HomeEducationLearningGraphic() {
  return (
    <View pointerEvents="none" style={styles.educationGraphic} accessibilityElementsHidden>
      <View style={styles.educationHaloLarge} />
      <View style={styles.educationHaloSmall} />
      <View style={styles.lungWrap}>
        <View style={[styles.lungLobe, styles.lungLobeLeft]}>
          <Ionicons name="pulse-outline" size={20} color="#6651C7" />
        </View>
        <View style={[styles.lungLobe, styles.lungLobeRight]}>
          <Ionicons name="pulse-outline" size={20} color="#6651C7" />
        </View>
        <View style={styles.airwayStem} />
        <View style={styles.airwayTop} />
      </View>
      <View style={styles.monitor}>
        <View style={styles.monitorScreen}>
          <Ionicons name="pulse-outline" size={21} color="#52B8D4" />
        </View>
        <View style={styles.monitorKnobRow}>
          <View style={styles.monitorKnob} />
          <View style={styles.monitorKnob} />
        </View>
      </View>
      <View style={styles.tubeA} />
      <View style={styles.tubeB} />
      <View style={[styles.spark, styles.sparkOne]} />
      <View style={[styles.spark, styles.sparkTwo]} />
      <View style={[styles.spark, styles.sparkThree]} />
    </View>
  );
}


export function HomeInstrumentGraphic({
  kind,
  tone,
  status = 'ok',
}: {
  kind: 'next' | 'off' | 'schedule' | 'personnel' | 'load' | 'equipment';
  tone: 'blue' | 'lavender' | 'sage' | 'amber' | 'teal' | 'coral';
  status?: 'ok' | 'warning' | 'neutral';
}) {
  const accentMap = {
    blue: '#4E79BD',
    lavender: '#7162CD',
    sage: '#5C8C62',
    amber: '#C68A2A',
    teal: '#318E8A',
    coral: '#D87362',
  } as const;
  const accent = accentMap[tone];

  if (kind === 'next') {
    return (
      <View pointerEvents="none" style={styles.instrumentGraphic} accessibilityElementsHidden>
        <View style={styles.calendarBlocksRow}>
          {[0, 1, 2, 3, 4].map((index) => (
            <View
              key={index}
              style={[
                styles.calendarBlock,
                {
                  height: 8 + ((index % 3) * 4),
                  backgroundColor: index >= 3 ? 'rgba(216,115,98,0.66)' : 'rgba(78,121,189,0.34)',
                },
              ]}
            />
          ))}
        </View>
        <View style={styles.instrumentBaseline} />
      </View>
    );
  }

  if (kind === 'off') {
    return (
      <View pointerEvents="none" style={styles.instrumentGraphic} accessibilityElementsHidden>
        <Ionicons name="sunny" size={18} color="#79A263" style={styles.offSun} />
        <View style={[styles.offHill, styles.offHillBack]} />
        <View style={[styles.offHill, styles.offHillFront]} />
        <View style={styles.offTreeTrunk} />
        <View style={styles.offTreeCrown} />
      </View>
    );
  }

  if (kind === 'schedule') {
    return (
      <View pointerEvents="none" style={[styles.instrumentGraphic, styles.weekGraphic]} accessibilityElementsHidden>
        {[10, 22, 15, 27, 18, 31, 13].map((height, index) => (
          <View key={index} style={styles.weekBarSlot}>
            <View style={[styles.weekBar, { height, backgroundColor: index === 4 ? accent : 'rgba(78,121,189,0.34)' }]} />
          </View>
        ))}
      </View>
    );
  }

  if (kind === 'personnel') {
    return (
      <View pointerEvents="none" style={styles.instrumentGraphic} accessibilityElementsHidden>
        <View style={styles.folderBack} />
        <View style={[styles.folderFront, { borderColor: 'rgba(113,98,205,0.34)' }]}>
          <View style={styles.folderLine} />
          <View style={[styles.folderLine, { width: 25 }]} />
        </View>
        <View
          style={[
            styles.folderCheck,
            status === 'warning' && { backgroundColor: '#D87362', borderColor: '#FFF4F0' },
            status === 'neutral' && { backgroundColor: '#8A96A8', borderColor: '#F7F5FF' },
          ]}
        >
          <Ionicons
            name={status === 'warning' ? 'warning' : status === 'neutral' ? 'ellipsis-horizontal' : 'checkmark'}
            size={12}
            color="#FFFFFF"
          />
        </View>
      </View>
    );
  }

  if (kind === 'load') {
    return (
      <View pointerEvents="none" style={styles.instrumentGraphic} accessibilityElementsHidden>
        <View style={styles.loadScaleRow}>
          <View style={[styles.loadScaleSegment, { backgroundColor: '#74A76E' }]} />
          <View style={[styles.loadScaleSegment, { backgroundColor: '#E1B250' }]} />
          <View style={[styles.loadScaleSegment, { backgroundColor: '#E77C63' }]} />
        </View>
        <View style={styles.loadNeedleTrack}>
          <View style={styles.loadNeedle} />
          <View style={styles.loadNeedleDot} />
        </View>
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={styles.instrumentGraphic} accessibilityElementsHidden>
      <View style={styles.deviceBody}>
        <View style={styles.deviceScreen}>
          <Ionicons name="pulse-outline" size={19} color="#43B7C2" />
        </View>
        <View style={styles.deviceControls}>
          <View style={styles.deviceControlDot} />
          <View style={styles.deviceControlDot} />
        </View>
      </View>
      <View style={styles.deviceCheck}>
        <Ionicons name="checkmark" size={11} color="#FFFFFF" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({

  instrumentGraphic: {
    width: '100%',
    height: 48,
    position: 'relative',
    justifyContent: 'flex-end',
  },
  instrumentBaseline: {
    height: 1,
    backgroundColor: 'rgba(16,33,61,0.09)',
    width: '100%',
  },
  calendarBlocksRow: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
  },
  calendarBlock: {
    flex: 1,
    maxWidth: 12,
    marginHorizontal: 2,
    borderRadius: 3,
  },
  offSun: {
    position: 'absolute',
    right: 5,
    top: 1,
  },
  offHill: {
    position: 'absolute',
    bottom: 0,
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
  },
  offHillBack: {
    left: 4,
    width: 58,
    height: 23,
    backgroundColor: 'rgba(113,162,99,0.13)',
  },
  offHillFront: {
    right: 2,
    width: 48,
    height: 18,
    backgroundColor: 'rgba(113,162,99,0.20)',
  },
  offTreeTrunk: {
    position: 'absolute',
    right: 17,
    bottom: 3,
    width: 2,
    height: 18,
    borderRadius: 2,
    backgroundColor: 'rgba(74,128,86,0.60)',
  },
  offTreeCrown: {
    position: 'absolute',
    right: 10,
    bottom: 14,
    width: 16,
    height: 19,
    borderRadius: 10,
    backgroundColor: 'rgba(92,140,98,0.45)',
  },
  weekGraphic: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
  },
  weekBarSlot: {
    flex: 1,
    height: 38,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  weekBar: {
    width: 6,
    borderRadius: 4,
  },
  folderBack: {
    position: 'absolute',
    left: 8,
    bottom: 6,
    width: 44,
    height: 29,
    borderRadius: 7,
    backgroundColor: 'rgba(113,98,205,0.16)',
    transform: [{ rotate: '-4deg' }],
  },
  folderFront: {
    position: 'absolute',
    left: 18,
    bottom: 3,
    width: 52,
    height: 35,
    borderRadius: 8,
    backgroundColor: 'rgba(113,98,205,0.20)',
    borderWidth: 1,
    padding: 7,
    gap: 5,
  },
  folderLine: {
    width: 31,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(113,98,205,0.26)',
  },
  folderCheck: {
    position: 'absolute',
    right: 2,
    bottom: 1,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#4D8B60',
    borderWidth: 2,
    borderColor: '#F7F5FF',
  },
  loadScaleRow: {
    height: 18,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  loadScaleSegment: {
    flex: 1,
    height: 8,
    borderRadius: 999,
  },
  loadNeedleTrack: {
    height: 27,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  loadNeedle: {
    position: 'absolute',
    bottom: 6,
    width: 2,
    height: 22,
    borderRadius: 2,
    backgroundColor: '#16345A',
    transform: [{ rotate: '7deg' }],
  },
  loadNeedleDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#16345A',
  },
  deviceBody: {
    position: 'absolute',
    right: 6,
    bottom: 2,
    width: 58,
    height: 43,
    borderRadius: 9,
    padding: 5,
    backgroundColor: '#3C6070',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.82)',
    transform: [{ rotate: '4deg' }],
  },
  deviceScreen: {
    height: 25,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B2D3D',
  },
  deviceControls: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 3,
  },
  deviceControlDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  deviceCheck: {
    position: 'absolute',
    left: 6,
    bottom: 5,
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: '#4D8B60',
    borderWidth: 2,
    borderColor: '#EFF9F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftGraphic: {
    width: '100%',
    minHeight: 108,
    justifyContent: 'flex-end',
  },
  skyRow: {
    position: 'absolute',
    top: 1,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  skyIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  skyIconNight: {
    backgroundColor: 'rgba(116,97,210,0.15)',
  },
  skyDash: {
    flex: 1,
    height: 1,
    marginHorizontal: 8,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(208,228,255,0.35)',
  },
  ribbonStage: {
    height: 58,
    marginTop: 18,
    justifyContent: 'center',
  },
  ribbonSide: {
    position: 'absolute',
    top: 26,
    height: 15,
    width: '27%',
    borderRadius: 999,
    backgroundColor: 'rgba(125,133,210,0.42)',
  },
  ribbonSideLeft: {
    left: 0,
    transform: [{ rotate: '-5deg' }],
  },
  ribbonSideRight: {
    right: 0,
    backgroundColor: 'rgba(76,99,145,0.45)',
    transform: [{ rotate: '5deg' }],
  },
  ribbonActive: {
    position: 'absolute',
    left: '22%',
    right: '22%',
    top: 21,
    minHeight: 26,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F47463',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  ribbonActiveText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '900',
  },
  ribbonMarker: {
    position: 'absolute',
    top: 7,
    alignItems: 'center',
    gap: 4,
  },
  ribbonMarkerLeft: { left: '20%' },
  ribbonMarkerRight: { right: '19%' },
  ribbonMarkerDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  ribbonTime: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '900',
  },
  hospitalScene: {
    height: 36,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(208,228,255,0.18)',
  },
  ambulance: {
    marginRight: 2,
    marginBottom: 2,
  },
  hospitalMain: {
    width: 36,
    height: 34,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'rgba(208,228,255,0.28)',
    alignItems: 'center',
    paddingTop: 5,
    backgroundColor: 'rgba(255,255,255,0.015)',
  },
  hospitalWing: {
    width: 26,
    height: 22,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(208,228,255,0.20)',
  },
  hospitalWingSmall: {
    width: 19,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(208,228,255,0.17)',
  },
  hospitalDoor: {
    width: 9,
    height: 9,
    marginTop: 'auto',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(208,228,255,0.25)',
  },

  educationGraphic: {
    width: 132,
    height: 108,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  educationHaloLarge: {
    position: 'absolute',
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: 'rgba(102,81,199,0.08)',
    left: 2,
    top: 2,
  },
  educationHaloSmall: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(64,157,201,0.08)',
    right: 2,
    bottom: 1,
  },
  lungWrap: {
    position: 'absolute',
    left: 13,
    top: 17,
    width: 78,
    height: 71,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  lungLobe: {
    width: 35,
    height: 54,
    backgroundColor: 'rgba(102,81,199,0.15)',
    borderWidth: 2,
    borderColor: 'rgba(102,81,199,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lungLobeLeft: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 11,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 15,
    transform: [{ rotate: '5deg' }],
  },
  lungLobeRight: {
    borderTopLeftRadius: 11,
    borderTopRightRadius: 26,
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 26,
    transform: [{ rotate: '-5deg' }],
  },
  airwayStem: {
    position: 'absolute',
    left: 51,
    top: 4,
    width: 4,
    height: 34,
    borderRadius: 3,
    backgroundColor: 'rgba(102,81,199,0.54)',
  },
  airwayTop: {
    position: 'absolute',
    left: 44,
    top: 3,
    width: 18,
    height: 7,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: 'rgba(102,81,199,0.54)',
  },
  monitor: {
    position: 'absolute',
    width: 48,
    height: 55,
    right: 3,
    top: 38,
    borderRadius: 11,
    backgroundColor: '#6D68C8',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.82)',
    padding: 5,
  },
  monitorScreen: {
    height: 35,
    borderRadius: 7,
    backgroundColor: '#0C2D4A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monitorKnobRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 5,
    justifyContent: 'flex-end',
  },
  monitorKnob: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.78)',
  },
  tubeA: {
    position: 'absolute',
    right: 34,
    bottom: 7,
    width: 42,
    height: 24,
    borderRightWidth: 3,
    borderBottomWidth: 3,
    borderColor: 'rgba(102,81,199,0.48)',
    borderBottomRightRadius: 18,
  },
  tubeB: {
    position: 'absolute',
    right: 73,
    bottom: 8,
    width: 24,
    height: 20,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderColor: 'rgba(102,81,199,0.40)',
    borderBottomLeftRadius: 14,
  },
  spark: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: 'rgba(102,81,199,0.38)',
    transform: [{ rotate: '45deg' }],
  },
  sparkOne: { top: 15, right: 18 },
  sparkTwo: { top: 31, right: 1 },
  sparkThree: { bottom: 12, left: 5 },
});
