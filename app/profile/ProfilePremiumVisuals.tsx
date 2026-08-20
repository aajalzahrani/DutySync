import React from 'react';
import { StyleSheet, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

export type ProfileInstrumentKind =
  | 'details'
  | 'security'
  | 'notifications'
  | 'directory'
  | 'tools'
  | 'education'
  | 'management'
  | 'operation'
  | 'viewAs'
  | 'owner'
  | 'schedule'
  | 'support';

const TONES = {
  blue: '#4E79BD',
  sage: '#4D8B60',
  coral: '#D87362',
  lavender: '#7162CD',
  teal: '#318E8A',
  amber: '#C68A2A',
} as const;

export function ProfileIdentityOrbitGraphic({ compact = false }: { compact?: boolean }) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      style={[styles.identityStage, compact && styles.identityStageCompact]}
    >
      <View style={[styles.identityCanvas, compact && styles.identityCanvasCompact]}>
        <View style={[styles.orbit, styles.orbitOuter]} />
        <View style={[styles.orbit, styles.orbitMiddle]} />
        <View style={[styles.orbit, styles.orbitInner]} />

        <View style={styles.identityDocumentShadow} />
        <View style={styles.identityDocument}>
          <View style={styles.identityPortrait}>
            <Ionicons name="person" size={22} color="#6B64CE" />
          </View>
          <View style={styles.identityLines}>
            <View style={[styles.identityLine, styles.identityLineStrong]} />
            <View style={styles.identityLine} />
            <View style={[styles.identityLine, styles.identityLineShort]} />
          </View>
        </View>

        <OrbitNode icon="people" tone="blue" style={styles.nodePeople} compact={false} />
        <OrbitNode icon="shield-checkmark" tone="sage" style={styles.nodeSecurity} compact={false} />
        <OrbitNode icon="school" tone="lavender" style={styles.nodeLearning} compact={false} />
        <OrbitNode icon="calendar" tone="blue" style={styles.nodeCalendar} compact={false} />
        <OrbitNode icon="notifications" tone="coral" style={styles.nodeNotifications} compact={false} />

        <View style={[styles.orbitSpark, styles.orbitSparkOne]} />
        <View style={[styles.orbitSpark, styles.orbitSparkTwo]} />
        <View style={[styles.orbitSpark, styles.orbitSparkThree]} />
      </View>
    </View>
  );
}

function OrbitNode({
  icon,
  tone,
  style,
  compact,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tone: keyof typeof TONES;
  style: any;
  compact: boolean;
}) {
  const accent = TONES[tone];
  return (
    <View style={[styles.orbitNode, compact && styles.orbitNodeCompact, { borderColor: `${accent}55` }, style]}>
      <Ionicons name={icon} size={compact ? 11 : 13} color={accent} />
    </View>
  );
}

export function ProfileInstrumentGraphic({
  kind,
  tone,
}: {
  kind: ProfileInstrumentKind;
  tone: keyof typeof TONES;
}) {
  const accent = TONES[tone];

  if (kind === 'details') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.miniIdBack, { backgroundColor: `${accent}16` }]} />
        <View style={[styles.miniIdCard, { borderColor: `${accent}42` }]}>
          <View style={[styles.miniAvatar, { backgroundColor: `${accent}24` }]}>
            <Ionicons name="person" size={14} color={accent} />
          </View>
          <View style={styles.miniIdLines}>
            <View style={[styles.miniLine, { backgroundColor: `${accent}50` }]} />
            <View style={[styles.miniLine, styles.miniLineShort, { backgroundColor: `${accent}2E` }]} />
          </View>
        </View>
      </View>
    );
  }

  if (kind === 'security') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.shieldHalo, { backgroundColor: `${accent}12` }]} />
        <View style={[styles.shieldBody, { borderColor: `${accent}48`, backgroundColor: `${accent}14` }]}>
          <Ionicons name="finger-print" size={27} color={accent} />
        </View>
        <View style={[styles.securityDot, { backgroundColor: accent }]} />
      </View>
    );
  }

  if (kind === 'notifications') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.notificationRing, styles.notificationRingOuter, { borderColor: `${accent}20` }]} />
        <View style={[styles.notificationRing, styles.notificationRingInner, { borderColor: `${accent}34` }]} />
        <View style={[styles.notificationBell, { backgroundColor: `${accent}18` }]}>
          <Ionicons name="notifications" size={24} color={accent} />
        </View>
      </View>
    );
  }

  if (kind === 'directory' || kind === 'management') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.peopleNode, styles.peopleNodeLeft, { backgroundColor: `${accent}1C` }]}>
          <Ionicons name="person" size={12} color={accent} />
        </View>
        <View style={[styles.peopleNode, styles.peopleNodeCenter, { backgroundColor: `${accent}24` }]}>
          <Ionicons name="people" size={19} color={accent} />
        </View>
        <View style={[styles.peopleNode, styles.peopleNodeRight, { backgroundColor: `${accent}1C` }]}>
          <Ionicons name={kind === 'management' ? 'folder-open' : 'chatbubble-ellipses'} size={12} color={accent} />
        </View>
        <View style={[styles.connector, { backgroundColor: `${accent}28` }]} />
      </View>
    );
  }

  if (kind === 'tools') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={styles.toolGrid}>
          {[0, 1, 2, 3].map((item) => (
            <View key={item} style={[styles.toolGridCell, { backgroundColor: `${accent}${item === 3 ? '30' : '18'}` }]} />
          ))}
        </View>
        <View style={[styles.toolBadge, { backgroundColor: `${accent}22` }]}>
          <Ionicons name="construct" size={16} color={accent} />
        </View>
      </View>
    );
  }

  if (kind === 'education') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.book, styles.bookBack, { backgroundColor: `${accent}16` }]} />
        <View style={[styles.book, styles.bookMiddle, { backgroundColor: `${accent}22` }]} />
        <View style={[styles.book, styles.bookFront, { backgroundColor: `${accent}30` }]} />
        <Ionicons name="school" size={25} color={accent} style={styles.educationCap} />
      </View>
    );
  }

  if (kind === 'operation') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.operationLayer, styles.operationLayerBack, { backgroundColor: `${accent}12` }]} />
        <View style={[styles.operationLayer, styles.operationLayerMiddle, { backgroundColor: `${accent}1D` }]} />
        <View style={[styles.operationLayer, styles.operationLayerFront, { backgroundColor: `${accent}28` }]}>
          <Ionicons name="layers" size={18} color={accent} />
        </View>
        <View style={[styles.operationPulse, { backgroundColor: accent }]} />
      </View>
    );
  }

  if (kind === 'viewAs') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.eyeOrbit, { borderColor: `${accent}32` }]} />
        <View style={[styles.eyeCore, { backgroundColor: `${accent}1C` }]}>
          <Ionicons name="eye" size={24} color={accent} />
        </View>
        <View style={[styles.previewBadge, { backgroundColor: `${accent}20` }]}>
          <Ionicons name="lock-closed" size={10} color={accent} />
        </View>
      </View>
    );
  }

  if (kind === 'owner') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.ownerHalo, { backgroundColor: `${accent}12` }]} />
        <View style={[styles.ownerBadge, { backgroundColor: `${accent}20`, borderColor: `${accent}42` }]}>
          <Ionicons name="shield-checkmark" size={23} color={accent} />
        </View>
        <View style={[styles.ownerDot, { backgroundColor: accent }]} />
      </View>
    );
  }

  if (kind === 'schedule') {
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
        <View style={[styles.scheduleCard, { borderColor: `${accent}38`, backgroundColor: `${accent}12` }]}>
          <View style={[styles.scheduleHeader, { backgroundColor: `${accent}26` }]} />
          <View style={styles.scheduleDots}>
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <View key={item} style={[styles.scheduleDot, { backgroundColor: item === 3 ? accent : `${accent}36` }]} />
            ))}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View pointerEvents="none" accessibilityElementsHidden style={styles.instrumentStage}>
      <View style={[styles.supportCircle, { backgroundColor: `${accent}18` }]}>
        <Ionicons name="information-circle" size={24} color={accent} />
      </View>
      <View style={[styles.supportLine, { backgroundColor: `${accent}2B` }]} />
      <View style={[styles.supportLine, styles.supportLineShort, { backgroundColor: `${accent}1F` }]} />
    </View>
  );
}

export type ProfileDetailHeroKind =
  | 'details'
  | 'security'
  | 'notifications'
  | 'directory'
  | 'tools'
  | 'management'
  | 'operation'
  | 'owner'
  | 'policies'
  | 'about'
  | 'broadcast'
  | 'personnel'
  | 'health';

const DETAIL_ICONS: Record<ProfileDetailHeroKind, keyof typeof Ionicons.glyphMap> = {
  details: 'id-card-outline',
  security: 'finger-print-outline',
  notifications: 'notifications-outline',
  directory: 'people-circle-outline',
  tools: 'construct-outline',
  management: 'people-outline',
  operation: 'layers-outline',
  owner: 'shield-checkmark-outline',
  policies: 'document-text-outline',
  about: 'information-circle-outline',
  broadcast: 'megaphone-outline',
  personnel: 'folder-open-outline',
  health: 'pulse-outline',
};

export function ProfileDetailHeroGraphic({
  kind,
  tone = 'blue',
  compact = false,
}: {
  kind: ProfileDetailHeroKind;
  tone?: keyof typeof TONES;
  compact?: boolean;
}) {
  const accent = TONES[tone];
  const icon = DETAIL_ICONS[kind];
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={[styles.detailStage, compact && styles.detailStageCompact]}>
      <View style={[styles.detailOrbit, styles.detailOrbitOuter, { borderColor: `${accent}26` }]} />
      <View style={[styles.detailOrbit, styles.detailOrbitInner, { borderColor: `${accent}3A` }]} />
      <View style={[styles.detailPlateBack, { backgroundColor: `${accent}16` }]} />
      <View style={[styles.detailPlate, { backgroundColor: `${accent}20`, borderColor: `${accent}46` }]}>
        <Ionicons name={icon} size={compact ? 28 : 34} color={accent} />
      </View>
      <View style={[styles.detailNode, styles.detailNodeOne, { backgroundColor: `${accent}24` }]} />
      <View style={[styles.detailNode, styles.detailNodeTwo, { backgroundColor: `${accent}34` }]} />
      <View style={[styles.detailNode, styles.detailNodeThree, { backgroundColor: `${accent}1C` }]} />
      <View style={[styles.detailDash, { backgroundColor: `${accent}30` }]} />
      <View style={[styles.detailDash, styles.detailDashShort, { backgroundColor: `${accent}20` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  identityStage: {
    width: 182,
    height: 128,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityStageCompact: {
    width: 122,
    height: 104,
  },
  identityCanvas: {
    width: 182,
    height: 128,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityCanvasCompact: {
    transform: [{ scale: 0.68 }],
  },
  orbit: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(198,220,255,0.18)',
  },
  orbitOuter: { width: 174, height: 102, borderRadius: 90 },
  orbitMiddle: { width: 136, height: 82, borderRadius: 70, transform: [{ rotate: '-9deg' }] },
  orbitInner: { width: 100, height: 62, borderRadius: 52, transform: [{ rotate: '8deg' }] },
  identityDocumentShadow: {
    position: 'absolute',
    width: 82,
    height: 55,
    borderRadius: 13,
    backgroundColor: 'rgba(6,21,44,0.34)',
    transform: [{ translateY: 7 }, { rotate: '-3deg' }],
  },
  identityDocument: {
    width: 88,
    height: 58,
    borderRadius: 13,
    backgroundColor: 'rgba(248,251,255,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(191,214,250,0.62)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    gap: 7,
  },
  identityPortrait: {
    width: 28,
    height: 28,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEEAFE',
  },
  identityLines: { flex: 1, gap: 5 },
  identityLine: { height: 3, borderRadius: 2, backgroundColor: '#D6E2F3', width: '92%' },
  identityLineStrong: { backgroundColor: '#9EB5D4', width: '78%' },
  identityLineShort: { width: '60%' },
  orbitNode: {
    position: 'absolute',
    width: 31,
    height: 31,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(246,250,255,0.94)',
    borderWidth: 1,
  },
  orbitNodeCompact: { width: 25, height: 25, borderRadius: 10 },
  nodePeople: { left: 4, top: 42 },
  nodeSecurity: { right: 7, top: 13 },
  nodeLearning: { left: 35, bottom: 2 },
  nodeCalendar: { right: 25, bottom: 2 },
  nodeNotifications: { right: 0, top: 64 },
  orbitSpark: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(177,207,246,0.62)' },
  orbitSparkOne: { left: 33, top: 11 },
  orbitSparkTwo: { right: 47, top: 43 },
  orbitSparkThree: { left: 68, bottom: 15 },

  instrumentStage: {
    width: '100%',
    height: 54,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniIdBack: { position: 'absolute', width: 59, height: 36, borderRadius: 9, transform: [{ rotate: '-6deg' }, { translateX: -6 }] },
  miniIdCard: { width: 65, height: 41, borderRadius: 10, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.66)', flexDirection: 'row', alignItems: 'center', padding: 6, gap: 6 },
  miniAvatar: { width: 21, height: 21, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  miniIdLines: { flex: 1, gap: 4 },
  miniLine: { height: 3, borderRadius: 2, width: '88%' },
  miniLineShort: { width: '58%' },
  shieldHalo: { position: 'absolute', width: 48, height: 48, borderRadius: 24 },
  shieldBody: { width: 43, height: 47, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  securityDot: { position: 'absolute', width: 8, height: 8, borderRadius: 4, right: 18, bottom: 5, borderWidth: 2, borderColor: '#FFFFFF' },
  notificationRing: { position: 'absolute', borderWidth: 1 },
  notificationRingOuter: { width: 55, height: 44, borderRadius: 28 },
  notificationRingInner: { width: 43, height: 34, borderRadius: 22 },
  notificationBell: { width: 36, height: 36, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  peopleNode: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  peopleNodeLeft: { left: 18, width: 27, height: 27, borderRadius: 11 },
  peopleNodeCenter: { width: 38, height: 38, borderRadius: 15 },
  peopleNodeRight: { right: 18, width: 27, height: 27, borderRadius: 11 },
  connector: { position: 'absolute', width: 58, height: 2, borderRadius: 1 },
  toolGrid: { width: 47, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  toolGridCell: { width: 21, height: 20, borderRadius: 6 },
  toolBadge: { position: 'absolute', right: 14, bottom: 2, width: 27, height: 27, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.86)' },
  book: { position: 'absolute', width: 58, height: 11, borderRadius: 5, left: '50%', marginLeft: -29 },
  bookBack: { bottom: 7, transform: [{ rotate: '3deg' }] },
  bookMiddle: { bottom: 18, transform: [{ rotate: '-2deg' }] },
  bookFront: { bottom: 29 },
  educationCap: { position: 'absolute', top: -2, right: 17 },
  operationLayer: { position: 'absolute', width: 55, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  operationLayerBack: { transform: [{ translateX: -10 }, { rotate: '-8deg' }] },
  operationLayerMiddle: { transform: [{ translateX: 8 }, { rotate: '7deg' }] },
  operationLayerFront: { width: 45, height: 39, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  operationPulse: { position: 'absolute', width: 7, height: 7, borderRadius: 4, right: 16, top: 5, borderWidth: 2, borderColor: '#FFFFFF' },
  eyeOrbit: { position: 'absolute', width: 62, height: 38, borderRadius: 31, borderWidth: 1, transform: [{ rotate: '-8deg' }] },
  eyeCore: { width: 39, height: 39, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  previewBadge: { position: 'absolute', right: 13, bottom: 3, width: 23, height: 23, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  ownerHalo: { position: 'absolute', width: 53, height: 53, borderRadius: 27 },
  ownerBadge: { width: 42, height: 42, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ownerDot: { position: 'absolute', right: 16, top: 5, width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: '#FFFFFF' },
  scheduleCard: { width: 58, height: 46, borderRadius: 10, borderWidth: 1, overflow: 'hidden', padding: 7, paddingTop: 13 },
  scheduleHeader: { position: 'absolute', left: 0, right: 0, top: 0, height: 9 },
  scheduleDots: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  scheduleDot: { width: 8, height: 8, borderRadius: 3 },
  supportCircle: { width: 34, height: 34, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginLeft: -27 },
  supportLine: { position: 'absolute', right: 10, top: 18, width: 34, height: 4, borderRadius: 2 },
  supportLineShort: { top: 29, width: 24 },
  detailStage: { width: 150, height: 104, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  detailStageCompact: { transform: [{ scale: 0.82 }] },
  detailOrbit: { position: 'absolute', borderWidth: 1 },
  detailOrbitOuter: { width: 138, height: 82, borderRadius: 70, transform: [{ rotate: '-7deg' }] },
  detailOrbitInner: { width: 104, height: 64, borderRadius: 54, transform: [{ rotate: '8deg' }] },
  detailPlateBack: { position: 'absolute', width: 67, height: 60, borderRadius: 21, transform: [{ translateX: 7 }, { translateY: 6 }, { rotate: '6deg' }] },
  detailPlate: { width: 66, height: 62, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.84)' },
  detailNode: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.74)' },
  detailNodeOne: { width: 14, height: 14, borderRadius: 7, left: 13, top: 34 },
  detailNodeTwo: { width: 10, height: 10, borderRadius: 5, right: 20, top: 12 },
  detailNodeThree: { width: 8, height: 8, borderRadius: 4, right: 15, bottom: 17 },
  detailDash: { position: 'absolute', width: 26, height: 3, borderRadius: 2, left: 9, bottom: 18 },
  detailDashShort: { width: 16, bottom: 10 },

});
