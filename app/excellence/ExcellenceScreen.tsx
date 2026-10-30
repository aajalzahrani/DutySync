import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { useAppSession } from '../session/AppSessionContext';
import { colors, shadow } from '../theme';
import type { ExcellenceChallenge, RcaChallengeDetail, RcaHub } from './excellenceTypes';
import { FORMAT_META, challengeStateCopy } from './rcaChallengeUi';
import { loadRcaChallenge, loadRcaHub } from './rcaChallengesService';
import RcaChallengeExperience from './RcaChallengeExperience';
import RcaChallengeManagement from './RcaChallengeManagement';

const NAV = [
  { key: 'home', label: 'Home', icon: 'sparkles-outline' },
  { key: 'challenges', label: 'Challenges', icon: 'flag-outline' },
  { key: 'leaderboard', label: 'League', icon: 'trophy-outline' },
  { key: 'rewards', label: 'Rewards', icon: 'gift-outline' },
  { key: 'achievements', label: 'Achievements', icon: 'ribbon-outline' },
] as const;

type SectionKey = typeof NAV[number]['key'] | 'management';

type Props = { user: any; onClose: () => void };

const ACHIEVEMENTS = [
  { id: 'clinical_champion', title: 'Clinical Champion', body: 'Win a Clinical challenge.', icon: 'pulse-outline', tone: '#E7F6FD' },
  { id: 'safety_champion', title: 'Safety Champion', body: 'Win a Safety challenge.', icon: 'shield-checkmark-outline', tone: '#E8F6EE' },
  { id: 'innovation_owner', title: 'Innovation Owner', body: 'Lead a winning improvement.', icon: 'bulb-outline', tone: '#FFF1D9' },
  { id: 'top_preceptor', title: 'Top Preceptor', body: 'Earn Education recognition.', icon: 'school-outline', tone: '#EEEAFE' },
  { id: 'team_champion', title: 'Team Champion', body: 'Win a Unit Cup with your team.', icon: 'people-outline', tone: '#E7F6FD' },
  { id: 'challenge_winner', title: 'Challenge Winner', body: 'Take a podium finish.', icon: 'trophy-outline', tone: '#FFE8E3' },
];

export default function ExcellenceScreen({ user, onClose }: Props) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const canManage = session.canonicalRole === 'owner'
    && !session.isShowcaseActive
    && !session.isViewAsActive
    && session.verificationStatus === 'verified';
  const readOnlyPreview = session.isViewAsActive;
  const compact = width < 390 || fontScale > 1.12;
  const tight = width < 350 || fontScale > 1.28;
  const [section, setSection] = useState<SectionKey>('home');
  const [hub, setHub] = useState<RcaHub | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<RcaChallengeDetail | null>(null);
  const [openingId, setOpeningId] = useState('');

  async function load(force = false) {
    if (force) setRefreshing(true); else setLoading(true);
    try { setHub(await loadRcaHub(force)); }
    catch (error: any) { Alert.alert('RCA Challenges', error?.message || 'Challenges are taking a quick break. Please try again.'); }
    finally { setLoading(false); setRefreshing(false); }
  }

  useEffect(() => { void load(false); }, []);
  useEffect(() => {
    if (!canManage && section === 'management') setSection('home');
  }, [canManage, section]);

  async function openChallenge(challenge: ExcellenceChallenge) {
    if (openingId) return;
    setOpeningId(challenge.id);
    try { setSelected(await loadRcaChallenge(challenge.id)); }
    catch (error: any) { Alert.alert('Could not open challenge', error?.message || 'Please try again.'); }
    finally { setOpeningId(''); }
  }

  if (selected) {
    return (
      <SafeAreaView
        style={[
          s.safe,
          Platform.OS === 'ios' && {
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 0),
            paddingLeft: Math.max(insets.left, 0),
            paddingRight: Math.max(insets.right, 0),
          },
        ]}
        edges={Platform.OS === 'ios' ? [] : ['top', 'bottom', 'left', 'right']}
      >
        <RcaChallengeExperience initial={selected} onBack={() => setSelected(null)} onChanged={() => void load(true)} readOnly={readOnlyPreview} />
      </SafeAreaView>
    );
  }

  if (section === 'management' && canManage) {
    return (
      <SafeAreaView
        style={[
          s.safe,
          Platform.OS === 'ios' && {
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 0),
            paddingLeft: Math.max(insets.left, 0),
            paddingRight: Math.max(insets.right, 0),
          },
        ]}
        edges={Platform.OS === 'ios' ? [] : ['top', 'bottom', 'left', 'right']}
      >
        <View style={s.managementTop}><TouchableOpacity onPress={() => setSection('home')} style={s.backButton}><Ionicons name="arrow-back" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><View style={s.flex}><Text style={s.managementKicker}>RCA CHALLENGES</Text><Text style={s.managementTitle}>Challenge Management</Text></View><TouchableOpacity onPress={onClose} style={s.backButton}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View>
        <RcaChallengeManagement onChanged={() => void load(true)} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
        style={[
          s.safe,
          Platform.OS === 'ios' && {
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 0),
            paddingLeft: Math.max(insets.left, 0),
            paddingRight: Math.max(insets.right, 0),
          },
        ]}
        edges={Platform.OS === 'ios' ? [] : ['top', 'bottom', 'left', 'right']}
      >
      <View style={[s.header, tight && s.headerTight]}>
        <TouchableOpacity onPress={onClose} style={s.backButton} accessibilityRole="button" accessibilityLabel="Close RCA Challenges"><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
        <View style={s.headerCopy}><Text style={s.headerKicker}>RCA CHALLENGES</Text><Text style={s.headerTitle}>Challenges</Text></View>
        {canManage ? (
          <TouchableOpacity onPress={() => setSection('management')} style={s.manageButton} accessibilityRole="button" accessibilityLabel="Open Challenge Management"><Ionicons name="settings-outline" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
        ) : <View style={s.manageButtonPlaceholder} />}
      </View>

      <View style={s.navWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.navRow}>
          {NAV.map((item) => <TouchableOpacity key={item.key} onPress={() => setSection(item.key)} style={[s.navChip, section === item.key && s.navChipActive]} accessibilityRole="button" accessibilityState={{ selected: section === item.key }}><Ionicons name={item.icon as any} size={15} color={section === item.key ? '#fff' : appearanceColor(colors.navy2, 'text')} /><Text style={[s.navText, section === item.key && s.navTextActive]}>{item.label}</Text></TouchableOpacity>)}
        </ScrollView>
      </View>

      {loading && !hub ? <Loading /> : !hub ? <Empty title="Challenges are getting ready" body="Try again in a moment." icon="cloud-outline" action="Try Again" onAction={() => void load(true)} /> : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: tight ? 12 : compact ? 14 : 16, paddingBottom: Math.max(36, insets.bottom + 24) }} showsVerticalScrollIndicator={false} refreshControl={undefined}>
          {section === 'home' && <HomeSection hub={hub} compact={compact} refreshing={refreshing} onRefresh={() => void load(true)} onOpen={openChallenge} openingId={openingId} canManage={canManage} onManagement={() => setSection('management')} />}
          {section === 'challenges' && <ChallengesSection hub={hub} onOpen={openChallenge} openingId={openingId} />}
          {section === 'leaderboard' && <LeagueSection hub={hub} />}
          {section === 'rewards' && <RewardsSection hub={hub} />}
          {section === 'achievements' && <AchievementsSection hub={hub} compact={compact} />}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function HomeSection({ hub, compact, refreshing, onRefresh, onOpen, openingId, canManage, onManagement }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const active = hub.challenges.filter((item: ExcellenceChallenge) => ['active', 'live'].includes(item.state));
  const upcoming = hub.challenges.filter((item: ExcellenceChallenge) => item.state === 'upcoming');
  return <>
    <LinearGradient colors={['#071C38', '#0B2A52', '#153C68']} style={s.homeHero}>
      <View style={s.heroOrbA} /><View style={s.heroOrbB} />
      <View style={s.heroTopRow}><View style={s.heroSpark}><Ionicons name="sparkles" size={23} color="#FFD88A" /></View><TouchableOpacity onPress={onRefresh} style={s.heroRefresh}>{refreshing ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="refresh" size={17} color="#fff" />}</TouchableOpacity></View>
      <Text style={s.heroKicker}>YOUR {hub.season.label.toUpperCase()}</Text><Text style={[s.homeHeroTitle, compact && s.homeHeroTitleCompact]}>Compete. Learn. Achieve.</Text><Text style={s.homeHeroBody}>Clinical challenges, team battles and recognition built around the work that matters.</Text>
      <View style={s.metricRow}><HeroMetric value={String(hub.season.points || 0)} label="Points" /><HeroMetric value={String(hub.season.wins || 0)} label="Wins" /><HeroMetric value={String(active.length)} label="Open" /></View>
    </LinearGradient>

    <SectionHeading eyebrow="PLAY NOW" title={active.length ? 'Open challenges' : 'No open challenges yet'} action={hub.challenges.length ? 'See all' : undefined} onAction={() => {}} />
    {active.length ? active.slice(0, 4).map((challenge: ExcellenceChallenge) => <ChallengeCard key={challenge.id} challenge={challenge} onPress={() => onOpen(challenge)} loading={openingId === challenge.id} />) : <EmptyCard icon="hourglass-outline" title="Next challenge coming soon" body={upcoming.length ? `${upcoming.length} challenge${upcoming.length === 1 ? '' : 's'} already lined up.` : canManage ? 'Challenge Management is ready when you want to create the first one.' : 'New challenges will appear here when they are published.'} />}

    {!!upcoming.length && <><SectionHeading eyebrow="COMING UP" title="On the horizon" /><View style={s.upcomingRail}>{upcoming.slice(0, 3).map((challenge: ExcellenceChallenge) => <View key={challenge.id} style={s.upcomingCard}><View style={s.upcomingIcon}><Ionicons name={FORMAT_META[challenge.format].icon as any} size={19} color={appearanceColor(colors.blue, 'info')} /></View><Text style={s.upcomingTitle} numberOfLines={2}>{challenge.isMystery ? 'Mystery Challenge' : challenge.title}</Text><Text style={s.upcomingMeta}>{FORMAT_META[challenge.format].label}</Text></View>)}</View></>}

    {canManage && <TouchableOpacity onPress={onManagement} activeOpacity={0.88} style={s.managementEntry}><View style={s.managementEntryIcon}><Ionicons name="settings-outline" size={22} color="#FFD88A" /></View><View style={s.flex}><Text style={s.managementEntryKicker}>OWNER CONTROL</Text><Text style={s.managementEntryTitle}>Challenge Management</Text><Text style={s.managementEntryBody}>Create competitions, review results and confirm winners.</Text></View><Ionicons name="chevron-forward" size={20} color="#fff" /></TouchableOpacity>}
  </>;
}

function ChallengesSection({ hub, onOpen, openingId }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const [filter, setFilter] = useState<'all' | 'open' | 'upcoming' | 'completed'>('all');
  const filtered = hub.challenges.filter((challenge: ExcellenceChallenge) => filter === 'all' ? challenge.status !== 'archived' : filter === 'open' ? ['active', 'live'].includes(challenge.state) : filter === 'upcoming' ? challenge.state === 'upcoming' : challenge.state === 'completed');
  return <><LinearGradient colors={['#0B274A', '#153B66']} style={s.sectionHero}><View style={s.sectionHeroIcon}><Ionicons name="flag" size={24} color="#FFD88A" /></View><Text style={s.sectionHeroKicker}>EXPLORE</Text><Text style={s.sectionHeroTitle}>Find your next challenge.</Text><Text style={s.sectionHeroBody}>Different formats. Different strengths. One season.</Text></LinearGradient><View style={s.filterRow}>{(['all','open','upcoming','completed'] as const).map((key) => <TouchableOpacity key={key} onPress={() => setFilter(key)} style={[s.filterChip, filter === key && s.filterChipActive]}><Text style={[s.filterText, filter === key && s.filterTextActive]}>{key === 'all' ? 'All' : key === 'open' ? 'Open' : key === 'upcoming' ? 'Upcoming' : 'Completed'}</Text></TouchableOpacity>)}</View>{filtered.length ? filtered.map((challenge: ExcellenceChallenge) => <ChallengeCard key={challenge.id} challenge={challenge} onPress={() => onOpen(challenge)} loading={openingId === challenge.id} />) : <EmptyCard icon="search-outline" title="Nothing here yet" body="Try another filter." />}</>;
}

function LeagueSection({ hub }: { hub: RcaHub }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  return <><LinearGradient colors={['#071C38', '#0B2A52', '#173D68']} style={s.sectionHero}><View style={s.sectionHeroIcon}><Ionicons name="trophy" size={25} color="#FFD88A" /></View><Text style={s.sectionHeroKicker}>CHALLENGE LEAGUE</Text><Text style={s.sectionHeroTitle}>The season is moving.</Text><Text style={s.sectionHeroBody}>Points build through confirmed wins and achievements.</Text></LinearGradient><View style={s.leagueCard}>{hub.leaderboard.length ? hub.leaderboard.map((row, index) => <View key={row.employeeId || index} style={s.leagueRow}><View style={[s.leagueRank, index === 0 && s.leagueRankTop]}><Text style={[s.leagueRankText, index === 0 && s.leagueRankTextTop]}>#{row.rank}</Text></View><View style={s.flex}><Text style={s.leagueName}>{row.name || 'Employee'}</Text><Text style={s.leagueMeta}>{row.wins || 0} win{row.wins === 1 ? '' : 's'}</Text></View><Text style={s.leaguePoints}>{row.points || 0}</Text><Text style={s.leaguePtsLabel}>pts</Text></View>) : <EmptyCard icon="podium-outline" title="The league starts with the first winner" body="Confirmed challenge results will shape the season leaderboard." />}</View></>;
}

function RewardsSection({ hub }: { hub: RcaHub }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const last = hub.season.lastReward;
  return <><LinearGradient colors={[appearance.color('#FFF5EA', 'surface'), appearance.color('#FFFDFC', 'elevated')]} style={s.rewardHero}><View style={s.rewardHeroIcon}><Ionicons name="gift" size={27} color={appearance.color(colors.coral, 'accent')} /></View><Text style={s.rewardKicker}>RECOGNITION</Text><Text style={s.rewardHeroTitle}>{hub.season.totalRewards ? `${hub.season.totalRewards} reward${hub.season.totalRewards === 1 ? '' : 's'} earned` : 'Recognition follows achievement.'}</Text><Text style={s.rewardHeroBody}>Rewards are unlocked through confirmed challenge results.</Text></LinearGradient>{last ? <View style={s.lastRewardCard}><View style={s.lastRewardIcon}><Ionicons name="sparkles" size={24} color={appearance.color('#9A6A1D', 'warning')} /></View><Text style={s.lastRewardKicker}>LATEST REWARD</Text><Text style={s.lastRewardTitle}>{last.reward?.label || 'Recognition Reward'}</Text><Text style={s.lastRewardBody}>{last.challengeTitle || 'RCA Challenge'}</Text></View> : <EmptyCard icon="gift-outline" title="Your first reward is waiting" body="Win a challenge to unlock recognition here." />}</>;
}

function AchievementsSection({ hub, compact }: { hub: RcaHub; compact: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const unlocked = new Set(hub.season.achievementIds || []);
  return <><LinearGradient colors={[appearance.color('#F6F1FF', 'violetSoft'), appearance.color('#FFFDFC', 'elevated')]} style={s.achievementHero}><View><Text style={s.achievementKicker}>ACHIEVEMENTS</Text><Text style={s.achievementTitle}>Build a record that lasts.</Text><Text style={s.achievementBody}>Season points reset. Achievements mark the wins you keep.</Text></View><View style={s.achievementHeroIcon}><Ionicons name="ribbon" size={27} color={appearance.color(colors.purple, 'violet')} /></View></LinearGradient><View style={s.achievementGrid}>{ACHIEVEMENTS.map((item) => { const active = unlocked.has(item.id); return <View key={item.id} style={[s.achievementCard, compact && s.achievementCardCompact, !active && s.achievementLocked]}><View style={[s.achievementIcon, { backgroundColor: appearance.color(item.tone, 'elevated') }, active && s.achievementIconActive]}><Ionicons name={active ? item.icon as any : 'lock-closed-outline'} size={22} color={active ? '#fff' : appearanceColor(colors.mutedText, 'secondary')} /></View><Text style={s.achievementCardTitle}>{item.title}</Text><Text style={s.achievementCardBody}>{item.body}</Text><View style={s.achievementState}><Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={14} color={active ? appearanceColor(colors.green, 'success') : appearanceColor(colors.mutedText, 'secondary')} /><Text style={[s.achievementStateText, active && { color: appearanceColor(colors.green, 'success') }]}>{active ? 'Unlocked' : 'Locked'}</Text></View></View>; })}</View></>;
}

function ChallengeCard({ challenge, onPress, loading }: { challenge: ExcellenceChallenge; onPress: () => void; loading?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles;
  const meta = FORMAT_META[challenge.format];
  return <TouchableOpacity onPress={onPress} activeOpacity={0.88} style={s.challengeCard}><View style={[s.challengeIcon, challenge.state === 'active' && s.challengeIconActive]}>{loading ? <ActivityIndicator size="small" color={appearanceColor(colors.blue, 'info')} /> : <Ionicons name={meta.icon as any} size={22} color={challenge.state === 'active' ? '#fff' : appearanceColor(colors.blue, 'info')} />}</View><View style={s.flex}><View style={s.challengeTop}><Text style={s.challengeFormat}>{meta.short.toUpperCase()}</Text><Text style={[s.challengeState, ['active','live'].includes(challenge.state) && s.challengeStateOpen]}>{challengeStateCopy(challenge.state)}</Text></View><Text style={s.challengeTitle} numberOfLines={2}>{challenge.isMystery && challenge.state === 'upcoming' ? 'Mystery Challenge' : challenge.title}</Text><View style={s.challengeMeta}><Text style={s.challengeMetaText}>{challenge.winnerRule === 'qualified' ? `${challenge.qualifyingScore}% qualifies` : `Top ${challenge.winnerCount}`}</Text><Text style={s.challengeDot}>•</Text><Text style={s.challengeMetaText}>{challenge.reward?.label || 'Recognition'}</Text></View></View><Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>;
}

function HeroMetric({ value, label }: { value: string; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles; return <View style={s.heroMetric}><Text style={s.heroMetricValue}>{value}</Text><Text style={s.heroMetricLabel}>{label}</Text></View>; }
function SectionHeading({ eyebrow, title, action, onAction }: { eyebrow: string; title: string; action?: string; onAction?: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles; return <View style={s.sectionHeading}><View style={s.flex}><Text style={s.sectionEyebrow}>{eyebrow}</Text><Text style={s.sectionTitle}>{title}</Text></View>{action && onAction ? <TouchableOpacity onPress={onAction} style={s.sectionAction}><Text style={s.sectionActionText}>{action}</Text><Ionicons name="chevron-forward" size={15} color={appearanceColor(colors.blue, 'info')} /></TouchableOpacity> : null}</View>; }
function EmptyCard({ icon, title, body }: { icon: string; title: string; body: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles; return <View style={s.emptyCard}><View style={s.emptyIcon}><Ionicons name={icon as any} size={23} color={appearanceColor(colors.blue, 'info')} /></View><Text style={s.emptyTitle}>{title}</Text><Text style={s.emptyBody}>{body}</Text></View>; }
function Empty({ title, body, icon, action, onAction }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles; return <View style={s.fullEmpty}><View style={s.emptyIcon}><Ionicons name={icon} size={25} color={appearanceColor(colors.blue, 'info')} /></View><Text style={s.emptyTitle}>{title}</Text><Text style={s.emptyBody}>{body}</Text>{action && <TouchableOpacity onPress={onAction} style={s.retryButton}><Text style={s.retryText}>{action}</Text></TouchableOpacity>}</View>; }
function Loading() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.excellence);
  const s = appearance.styles; return <View style={s.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} size="large" /><Text style={s.loadingText}>Opening RCA Challenges…</Text></View>; }

const baseReviewedStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  flex: { flex: 1 },
  header: { minHeight: 68, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTight: { paddingHorizontal: 12 },
  backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  manageButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  manageButtonPlaceholder: { width: 44, height: 44 },
  headerCopy: { flex: 1, minWidth: 0 },
  headerKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  headerTitle: { color: colors.navy, fontSize: 19, lineHeight: 23, fontWeight: '900', marginTop: 1 },
  managementTop: { minHeight: 68, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  managementKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  managementTitle: { color: colors.navy, fontSize: 17, fontWeight: '900', marginTop: 1 },
  navWrap: { minHeight: 50 },
  navRow: { paddingHorizontal: 14, gap: 7, alignItems: 'center' },
  navChip: { minHeight: 38, borderRadius: 13, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E9EE' },
  navChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  navText: { color: colors.navy2, fontSize: 9.5, fontWeight: '850' as any },
  navTextActive: { color: '#fff' },
  homeHero: { minHeight: 260, borderRadius: 30, padding: 20, overflow: 'hidden', ...shadow.soft },
  heroOrbA: { position: 'absolute', width: 250, height: 250, borderRadius: 125, right: -120, top: -130, backgroundColor: 'rgba(255,111,97,0.13)' },
  heroOrbB: { position: 'absolute', width: 180, height: 180, borderRadius: 90, left: -100, bottom: -110, backgroundColor: 'rgba(102,81,199,0.12)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroSpark: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  heroRefresh: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  heroKicker: { color: '#C2D6EA', fontSize: 9, fontWeight: '900', letterSpacing: 1.1, marginTop: 16 },
  homeHeroTitle: { color: '#fff', fontSize: 27, lineHeight: 32, fontWeight: '900', letterSpacing: -0.35, marginTop: 4 },
  homeHeroTitleCompact: { fontSize: 23, lineHeight: 28 },
  homeHeroBody: { color: '#D3E2F1', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 6, maxWidth: 520 },
  metricRow: { flexDirection: 'row', gap: 8, marginTop: 17 },
  heroMetric: { minWidth: 82, minHeight: 62, borderRadius: 17, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  heroMetricValue: { color: '#fff', fontSize: 18, fontWeight: '900' },
  heroMetricLabel: { color: '#BFD3E7', fontSize: 8.5, fontWeight: '800', marginTop: 1 },
  sectionHeading: { minHeight: 58, flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  sectionEyebrow: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  sectionTitle: { color: colors.navy, fontSize: 16, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  sectionAction: { minHeight: 40, borderRadius: 13, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.blueSoft },
  sectionActionText: { color: colors.blue, fontSize: 9.5, fontWeight: '900' },
  challengeCard: { minHeight: 102, borderRadius: 23, padding: 13, marginBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  challengeIcon: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  challengeIconActive: { backgroundColor: colors.blue },
  challengeTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  challengeFormat: { color: colors.blue, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.8 },
  challengeState: { color: colors.mutedText, fontSize: 8.5, fontWeight: '800' },
  challengeStateOpen: { color: colors.green },
  challengeTitle: { color: colors.navy, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 4 },
  challengeMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 5 },
  challengeMetaText: { color: colors.mutedText, fontSize: 8.7, fontWeight: '700' },
  challengeDot: { color: colors.coral, fontSize: 9, fontWeight: '900' },
  emptyCard: { minHeight: 150, borderRadius: 24, padding: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  emptyIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  emptyTitle: { color: colors.navy, fontSize: 14, fontWeight: '900', textAlign: 'center', marginTop: 9 },
  emptyBody: { color: colors.mutedText, fontSize: 10, lineHeight: 15, fontWeight: '600', textAlign: 'center', marginTop: 4, maxWidth: 310 },
  upcomingRail: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  upcomingCard: { flex: 1, minHeight: 132, borderRadius: 20, padding: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  upcomingIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  upcomingTitle: { color: colors.navy, fontSize: 11, lineHeight: 15, fontWeight: '900', marginTop: 8 },
  upcomingMeta: { color: colors.mutedText, fontSize: 8.5, fontWeight: '700', marginTop: 3 },
  managementEntry: { minHeight: 104, borderRadius: 24, marginTop: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: colors.navy, ...shadow.soft },
  managementEntryIcon: { width: 49, height: 49, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  managementEntryKicker: { color: '#C6D8EA', fontSize: 8.2, fontWeight: '900', letterSpacing: 0.9 },
  managementEntryTitle: { color: '#fff', fontSize: 13.5, fontWeight: '900', marginTop: 2 },
  managementEntryBody: { color: '#BFD2E5', fontSize: 9.3, lineHeight: 13, fontWeight: '600', marginTop: 2 },
  sectionHero: { minHeight: 190, borderRadius: 28, padding: 20, marginTop: 2, overflow: 'hidden', ...shadow.soft },
  sectionHeroIcon: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  sectionHeroKicker: { color: '#C5D9EB', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 14 },
  sectionHeroTitle: { color: '#fff', fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 4 },
  sectionHeroBody: { color: '#D3E1F0', fontSize: 10.5, lineHeight: 15, fontWeight: '600', marginTop: 5 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginVertical: 13 },
  filterChip: { minHeight: 38, borderRadius: 13, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E1E6EC' },
  filterChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.navy, fontSize: 9.5, fontWeight: '850' as any },
  filterTextActive: { color: '#fff' },
  leagueCard: { borderRadius: 24, marginTop: 14, padding: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  leagueRow: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E8EDF2' },
  leagueRank: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F6' },
  leagueRankTop: { backgroundColor: '#FFF1D9' },
  leagueRankText: { color: colors.navy, fontSize: 10, fontWeight: '900' },
  leagueRankTextTop: { color: '#9A6A1D' },
  leagueName: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  leagueMeta: { color: colors.mutedText, fontSize: 8.5, fontWeight: '700', marginTop: 2 },
  leaguePoints: { color: colors.navy, fontSize: 18, fontWeight: '900' },
  leaguePtsLabel: { color: colors.mutedText, fontSize: 8.5, fontWeight: '800', marginLeft: -6, marginTop: 7 },
  rewardHero: { minHeight: 205, borderRadius: 28, padding: 20, marginTop: 2, borderWidth: 1, borderColor: '#F6E5D3' },
  rewardHeroIcon: { width: 53, height: 53, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EB' },
  rewardKicker: { color: colors.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 14 },
  rewardHeroTitle: { color: colors.navy, fontSize: 22, lineHeight: 27, fontWeight: '900', marginTop: 4 },
  rewardHeroBody: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '600', marginTop: 5 },
  lastRewardCard: { borderRadius: 24, marginTop: 14, padding: 17, backgroundColor: '#FFF8E9', borderWidth: 1, borderColor: '#F0DEB7' },
  lastRewardIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0D1' },
  lastRewardKicker: { color: '#9A6A1D', fontSize: 8.5, fontWeight: '900', letterSpacing: 1, marginTop: 10 },
  lastRewardTitle: { color: colors.navy, fontSize: 16, fontWeight: '900', marginTop: 3 },
  lastRewardBody: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 3 },
  achievementHero: { minHeight: 180, borderRadius: 28, padding: 20, marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#E9E1FF' },
  achievementKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  achievementTitle: { color: colors.navy, fontSize: 21, lineHeight: 26, fontWeight: '900', marginTop: 4 },
  achievementBody: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '600', marginTop: 5, maxWidth: 270 },
  achievementHeroIcon: { width: 54, height: 54, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ECE6FF' },
  achievementGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 13 },
  achievementCard: { width: '48%', minHeight: 164, borderRadius: 22, padding: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  achievementCardCompact: { width: '100%', minHeight: 140 },
  achievementLocked: { opacity: 0.72 },
  achievementIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  achievementIconActive: { backgroundColor: colors.purple },
  achievementCardTitle: { color: colors.navy, fontSize: 12, lineHeight: 16, fontWeight: '900', marginTop: 9 },
  achievementCardBody: { color: colors.mutedText, fontSize: 9.2, lineHeight: 13, fontWeight: '600', marginTop: 3, flex: 1 },
  achievementState: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  achievementStateText: { color: colors.mutedText, fontSize: 8.5, fontWeight: '850' as any },
  fullEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  retryButton: { minHeight: 46, borderRadius: 15, marginTop: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral },
  retryText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: colors.navy, fontSize: 12, fontWeight: '900', marginTop: 8 },
});
