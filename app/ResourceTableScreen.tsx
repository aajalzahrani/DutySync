import React, { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { ResourceTableConfig, getDefaultResource } from './resourceDefaults';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { isDemoUser } from './demoData';
import { useAppSession } from './session/AppSessionContext';
import { setDoc } from './viewAs/guardedFirestore';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { adaptResourceAppearance } from './appearance/premiumEntryAppearance';

type DirectoryContact = {
  id: string;
  section: string;
  name: string;
  extension: string;
  pager: string;
  mobile: string;
};

type LeaveItem = {
  id: string;
  concern: string;
  during: string;
  after: string;
};

const RESOURCE_CACHE_PREFIX = 'dutysync:resource:v1';
const RESOURCE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const RESOURCE_EDIT_ROLES = new Set(['owner', 'operation']);
const resourceSettingsId = (documentId: string) => `resource_${documentId}`;
const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

export default function ResourceTableScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const s=useResourceStyles();
  const {palette}=usePremiumAppearance();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const documentId = route?.params?.documentId || 'rcaDirectory';
  const defaults = getDefaultResource(documentId);
  const canEditResource = RESOURCE_EDIT_ROLES.has(roleKey(user?.role));
  const demo = isDemoUser(user);
  const [resource, setResource] = useState<ResourceTableConfig>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedSection, setSelectedSection] = useState('All');
  const [directoryDraft, setDirectoryDraft] = useState<DirectoryContact[]>([]);
  const [leaveDraft, setLeaveDraft] = useState<LeaveItem[]>([]);

  const isDirectory = documentId === 'rcaDirectory';
  const isAbout = documentId === 'about';

  useEffect(() => {
    loadResource();
  }, [documentId]);

  async function loadResource(forceRefresh = false) {
    try {
      setLoading(true);
      if (demo) {
        const localResource = demoResource(documentId, defaults);
        setResource(localResource);
        setDirectoryDraft(rowsToDirectory(localResource.rows));
        setLeaveDraft(rowsToLeaveItems(localResource.rows));
        return;
      }
      const cacheKey = `${RESOURCE_CACHE_PREFIX}:${documentId}`;
      const cached = await AsyncStorage.getItem(cacheKey);
      if (cached && !forceRefresh && !canEditResource) {
        const parsed = JSON.parse(cached);
        const cacheAge = Date.now() - Number(parsed.cachedAt || 0);
        if (cacheAge >= 0 && cacheAge < RESOURCE_CACHE_TTL_MS && Array.isArray(parsed.rows)) {
          const cachedResource = {
            documentId,
            title: String(parsed.title || defaults.title),
            subtitle: String(parsed.subtitle || defaults.subtitle),
            rows: normalizeRows(parsed.rows),
          };
          setResource(cachedResource);
          setDirectoryDraft(rowsToDirectory(cachedResource.rows));
          setLeaveDraft(rowsToLeaveItems(cachedResource.rows));
          setLoading(false);
          return;
        }
      }

      const primarySnap = await getDoc(doc(db, 'settings', resourceSettingsId(documentId)));
      const legacySnap = primarySnap.exists() ? null : await getDoc(doc(db, 'resources', documentId));
      const data = primarySnap.exists() ? primarySnap.data() as any : legacySnap?.exists() ? legacySnap.data() as any : null;
      const savedRows = parseSavedRows(data);
      const next = savedRows.length
        ? {
            documentId,
            title: String(data.title || defaults.title),
            subtitle: String(data.subtitle || defaults.subtitle),
            rows: savedRows,
          }
        : defaults;
      setResource(next);
      setDirectoryDraft(rowsToDirectory(next.rows));
      setLeaveDraft(rowsToLeaveItems(next.rows));
      await AsyncStorage.setItem(cacheKey, JSON.stringify({ ...next, cachedAt: Date.now() }));
    } catch (error) {
      console.log('Resource load error:', error);
      setResource(defaults);
      setDirectoryDraft(rowsToDirectory(defaults.rows));
      setLeaveDraft(rowsToLeaveItems(defaults.rows));
    } finally {
      setLoading(false);
    }
  }

  const directory = useMemo(() => rowsToDirectory(resource.rows), [resource.rows]);
  const leaveItems = useMemo(() => rowsToLeaveItems(resource.rows), [resource.rows]);
  const activeDirectory = editing ? directoryDraft : directory;
  const activeLeave = editing ? leaveDraft : leaveItems;

  const sections = useMemo(() => {
    const unique = Array.from(new Set(activeDirectory.map((item) => item.section).filter(Boolean)));
    return ['All', ...unique];
  }, [activeDirectory]);

  const filteredDirectory = useMemo(() => {
    const term = search.trim().toLowerCase();
    return activeDirectory
      .filter((item) => {
        const sectionMatch = selectedSection === 'All' || item.section === selectedSection;
        const searchMatch = !term || [item.section, item.name, item.extension, item.pager, item.mobile].join(' ').toLowerCase().includes(term);
        return sectionMatch && searchMatch;
      })
      .sort((a, b) => {
        const mobileFirst = Number(Boolean(b.mobile)) - Number(Boolean(a.mobile));
        if (mobileFirst) return mobileFirst;
        return contactSortPriority(a) - contactSortPriority(b) || a.name.localeCompare(b.name, 'en') || a.section.localeCompare(b.section, 'en');
      });
  }, [activeDirectory, search, selectedSection]);

  async function saveResource() {
    if (!canEditResource) {
      Alert.alert('Not allowed', 'Only Owner and Operation can update this content.');
      return;
    }
    try {
      setSaving(true);
      const rows = isDirectory ? directoryToRows(directoryDraft) : leaveItemsToRows(leaveDraft);
      await setDoc(doc(db, 'settings', resourceSettingsId(documentId)), {
        title: resource.title,
        subtitle: resource.subtitle,
        rowsJson: JSON.stringify(rows),
        rowCount: rows.length,
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
      }, { merge: true });
      setResource((prev) => ({ ...prev, rows }));
      await AsyncStorage.setItem(`${RESOURCE_CACHE_PREFIX}:${documentId}`, JSON.stringify({ ...resource, rows, cachedAt: Date.now() }));
      setEditing(false);
      Alert.alert('Saved', `${resource.title} was updated.`);
    } catch (error) {
      console.log('Resource save error:', error);
      console.log('Resource save error:', error);
      const message = String((error as any)?.code || '');
      Alert.alert('Error', message.includes('permission') ? 'You do not have access to update this content.' : 'Could not save this resource. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={[ui.screen,{backgroundColor:palette.background}]} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={[ui.scroll, s.journeyScroll]}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => loadResource(true)} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ProfileJourneyHero
          title={resource.title}
          subtitle={resource.subtitle}
          eyebrow={isAbout ? 'ABOUT DUTYSYNC' : isDirectory ? 'COMMUNICATION DIRECTORY' : 'WORKFORCE RESOURCE'}
          kind={isAbout ? 'about' : isDirectory ? 'directory' : 'policies'}
          tone={isAbout ? 'blue' : isDirectory ? 'blue' : 'lavender'}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          preview={session.isViewAsActive}
          rightAccessory={canEditResource && !isAbout ? (
            <TouchableOpacity
              style={s.journeyEditBtn}
              onPress={() => setEditing((prev) => !prev)}
              activeOpacity={0.85}
              delayPressIn={0}
              hitSlop={TAP_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Close editing' : 'Edit resource'}
            >
              <Ionicons name={editing ? 'close' : 'create-outline'} size={20} color="#FFFFFF" />
            </TouchableOpacity>
          ) : undefined}
        />

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
        ) : isAbout ? (
          <AboutDetails title={resource.title} subtitle={resource.subtitle} rows={resource.rows} demo={demo} />
        ) : isDirectory ? (
          <>
            <View style={s.searchWrap}>
              <Ionicons name="search-outline" size={18} color={colors.mutedText} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search contact, area, extension"
                placeholderTextColor={palette.secondary}
                style={s.searchInput}
              />
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
              {sections.map((section) => (
                <TouchableOpacity key={section} style={[s.chip, selectedSection === section && s.chipOn]} onPress={() => setSelectedSection(section)} activeOpacity={0.86} delayPressIn={0}>
                  <Text style={[s.chipText, selectedSection === section && s.chipTextOn]}>{section}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {filteredDirectory.length ? filteredDirectory.map((contact) => editing ? (
              <DirectoryEditor
                key={contact.id}
                item={contact}
                onChange={(next) => updateDirectoryItem(contact.id, next)}
                onDelete={() => deleteDirectoryItem(contact.id)}
              />
            ) : (
              <DirectoryCard key={contact.id} item={contact} demo={demo} />
            )) : <EmptyBox title="No contacts found" subtitle="Try another keyword or section." />}

            {editing && <OwnerActions saving={saving} onAdd={addDirectoryItem} onSave={saveResource} />}
          </>
        ) : (
          <>
            <View style={s.leaveIntro}>
              <Ionicons name="chatbubbles-outline" size={23} color={colors.coral} />
              <Text style={s.leaveIntroText}>Choose the situation, then follow the action for working hours or after hours.</Text>
            </View>

            {activeLeave.map((item) => editing ? (
              <LeaveEditor key={item.id} item={item} onChange={(next) => updateLeaveItem(item.id, next)} onDelete={() => deleteLeaveItem(item.id)} />
            ) : (
              <LeaveCard key={item.id} item={item} />
            ))}

            {editing && <OwnerActions saving={saving} onAdd={addLeaveItem} onSave={saveResource} />}
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );

  function updateDirectoryItem(id: string, next: DirectoryContact) {
    setDirectoryDraft((prev) => prev.map((item) => item.id === id ? next : item));
  }

  function updateLeaveItem(id: string, next: LeaveItem) {
    setLeaveDraft((prev) => prev.map((item) => item.id === id ? next : item));
  }

  function deleteDirectoryItem(id: string) {
    setDirectoryDraft((prev) => prev.filter((item) => item.id !== id));
  }

  function deleteLeaveItem(id: string) {
    setLeaveDraft((prev) => prev.filter((item) => item.id !== id));
  }

  function addDirectoryItem() {
    setDirectoryDraft((prev) => [...prev, { id: `new_${Date.now()}`, section: 'Other Services', name: '', extension: '', pager: '', mobile: '' }]);
  }

  function addLeaveItem() {
    setLeaveDraft((prev) => [...prev, { id: `new_${Date.now()}`, concern: '', during: '', after: '' }]);
  }
}

function demoResource(documentId: string, defaults: ResourceTableConfig): ResourceTableConfig {
  if (documentId === 'about') {
    return {
      ...defaults,
      rows: [
        ['Item', 'Details', 'Action'],
        ['Environment', 'DutySync Demo', ''],
        ['Contact', 'demo.support@example.invalid', 'email'],
      ],
    };
  }
  if (documentId === 'leaveCommunication') {
    return {
      ...defaults,
      rows: [
        ['Concern', 'Time', 'Staff Action'],
        ['Area Clinical Concern', 'During working hours', 'Contact Demo Line Manager'],
        ['Area Clinical Concern', 'After working hours', 'Contact Demo On-call'],
        ['Emergency Leave', 'Any time', 'Contact Demo Shift Supervisor'],
      ],
    };
  }
  return {
    ...defaults,
    rows: [
      ['Section', 'Contact Person', 'Extension No.', 'Pager', 'Mobile'],
      ['Critical Care', 'Demo Critical Care Contact', '1001', '2001', '0000000001'],
      ['General Care', 'Demo General Care Contact', '1002', '2002', '0000000002'],
      ['Education', 'Demo Education Contact', '1003', '2003', '0000000003'],
      ['Operations', 'Demo Operations Contact', '1004', '2004', '0000000004'],
    ],
  };
}

function DirectoryCard({ item, demo }: { item: DirectoryContact; demo: boolean }) {
  const s=useResourceStyles();
  const hasDetails = !!item.extension || !!item.pager;
  return (
    <PremiumCard style={s.contactCard}>
      <View style={s.contactTop}>
        <View style={s.contactIcon}><Ionicons name="call-outline" size={18} color={colors.coral} /></View>
        <View style={s.contactTextWrap}>
          <Text style={s.sectionText}>{item.section}</Text>
          <Text style={s.contactName}>{item.name}</Text>
        </View>
      </View>
      {hasDetails && (
        <View style={s.infoGrid}>
          <InfoPill label="Ext" value={item.extension} />
          <InfoPill label="Pager / iPhone" value={item.pager} />
        </View>
      )}
      {!!item.mobile && (
        <TouchableOpacity style={s.callBtn} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`tel:${item.mobile}`)} activeOpacity={0.86} delayPressIn={0} hitSlop={TAP_HIT_SLOP}>
          <Ionicons name="call-outline" size={18} color="#fff" />
          <Text style={s.callText}>{formatPhone(item.mobile)}</Text>
        </TouchableOpacity>
      )}
    </PremiumCard>
  );
}

function LeaveCard({ item }: { item: LeaveItem }) {
  const s=useResourceStyles();
  const {resolved}=usePremiumAppearance();
  return (
    <PremiumCard>
      <View style={s.leaveHead}>
        <View style={s.leaveIcon}><Ionicons name={leaveIcon(item.concern) as any} size={20} color={resolved==='dark'?'#B8A7FF':colors.purple} /></View>
        <Text style={s.leaveTitle}>{item.concern}</Text>
      </View>
      <ActionBlock label="During Working Hours" value={item.during} tone="day" />
      <ActionBlock label="After Working Hours" value={item.after} tone="night" />
    </PremiumCard>
  );
}

function AboutDetails({ title, subtitle, rows, demo }: { title: string; subtitle?: string; rows: string[][]; demo: boolean }) {
  const s=useResourceStyles();
  const details = rows.slice(1).map((row, index) => ({
    id: `about_${index}`,
    label: String(row[0] || '').trim(),
    value: String(row[1] || '').trim(),
    action: String(row[2] || '').trim().toLowerCase(),
  })).filter((item) => item.label || item.value);

  const supportItem = details.find((item) => item.action === 'email');
  const primaryItem = details.find((item) => item.action !== 'email') || details[0];
  const secondaryItems = details.filter((item) => item.id !== primaryItem?.id && item.id !== supportItem?.id);

  return (
    <View style={s.aboutStack}>
      <PremiumCard style={s.aboutHeroCard}>
        <View style={s.aboutHeroBadge}>
          <Ionicons name="information-circle-outline" size={22} color={colors.coral} />
        </View>
        <Text style={s.aboutHeroEyebrow}>DutySync</Text>
        <Text style={s.aboutHeroTitle}>{title}</Text>
        {!!subtitle && <Text style={s.aboutHeroSub}>{subtitle}</Text>}
        {primaryItem ? (
          <View style={s.aboutPrimaryBlock}>
            <Text style={s.aboutPrimaryLabel}>{primaryItem.label}</Text>
            <Text style={s.aboutPrimaryValue}>{primaryItem.value}</Text>
          </View>
        ) : null}
      </PremiumCard>

      {supportItem ? (
        <PremiumCard style={s.aboutSupportCard}>
          <View style={s.aboutRow}>
            <View style={s.aboutIcon}>
              <Ionicons name="mail-outline" size={20} color={colors.coral} />
            </View>
            <View style={s.aboutCopy}>
              <Text style={s.aboutLabel}>{supportItem.label || 'Support'}</Text>
              <Text style={s.aboutValue}>{supportItem.value}</Text>
              <Text style={s.aboutHint}>Use this contact for app support and follow-up.</Text>
            </View>
          </View>
          {!!supportItem.value && (
            <TouchableOpacity style={s.callBtn} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`mailto:${supportItem.value}`)} activeOpacity={0.86} delayPressIn={0} hitSlop={TAP_HIT_SLOP}>
              <Ionicons name="mail-outline" size={18} color="#fff" />
              <Text style={s.callText}>{supportItem.value}</Text>
            </TouchableOpacity>
          )}
        </PremiumCard>
      ) : null}

      {secondaryItems.map((item) => (
        <PremiumCard key={item.id} style={s.aboutInfoCard}>
          <View style={s.aboutRow}>
            <View style={s.aboutIcon}>
              <Ionicons name="sparkles-outline" size={20} color={colors.coral} />
            </View>
            <View style={s.aboutCopy}>
              <Text style={s.aboutLabel}>{item.label}</Text>
              <Text style={s.aboutValue}>{item.value}</Text>
            </View>
          </View>
        </PremiumCard>
      ))}
    </View>
  );
}

function InfoPill({ label, value }: { label: string; value: string }) {
  const s=useResourceStyles();
  if (!value) return null;
  return (
    <View style={s.infoPill}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue}>{value}</Text>
    </View>
  );
}

function ActionBlock({ label, value, tone }: { label: string; value: string; tone: 'day' | 'night' }) {
  const s=useResourceStyles();
  return (
    <View style={[s.actionBlock, tone === 'night' && s.actionBlockNight]}>
      <Text style={s.actionLabel}>{label}</Text>
      <Text style={s.actionValue}>{value || 'Not available'}</Text>
    </View>
  );
}

function DirectoryEditor({ item, onChange, onDelete }: { item: DirectoryContact; onChange: (next: DirectoryContact) => void; onDelete: () => void }) {
  const s=useResourceStyles();
  return (
    <PremiumCard>
      <View style={s.editorHead}>
        <Text style={s.editorTitle}>Directory Contact</Text>
        <TouchableOpacity style={s.deleteBtn} onPress={onDelete} activeOpacity={0.85}>
          <Ionicons name="trash-outline" size={17} color={colors.red} />
          <Text style={s.deleteText}>Delete</Text>
        </TouchableOpacity>
      </View>
      <EditInput label="Section" value={item.section} onChangeText={(v) => onChange({ ...item, section: v })} />
      <EditInput label="Contact" value={item.name} onChangeText={(v) => onChange({ ...item, name: v })} />
      <View style={s.editGrid}>
        <EditInput label="Extension" value={item.extension} onChangeText={(v) => onChange({ ...item, extension: v })} />
        <EditInput label="Pager / iPhone" value={item.pager} onChangeText={(v) => onChange({ ...item, pager: v })} />
      </View>
      <EditInput label="Mobile for Quick Call" value={item.mobile} onChangeText={(v) => onChange({ ...item, mobile: v })} />
    </PremiumCard>
  );
}

function LeaveEditor({ item, onChange, onDelete }: { item: LeaveItem; onChange: (next: LeaveItem) => void; onDelete: () => void }) {
  const s=useResourceStyles();
  return (
    <PremiumCard>
      <View style={s.editorHead}>
        <Text style={s.editorTitle}>Leave Rule</Text>
        <TouchableOpacity style={s.deleteBtn} onPress={onDelete} activeOpacity={0.85}>
          <Ionicons name="trash-outline" size={17} color={colors.red} />
          <Text style={s.deleteText}>Delete</Text>
        </TouchableOpacity>
      </View>
      <EditInput label="Concern" value={item.concern} onChangeText={(v) => onChange({ ...item, concern: v })} />
      <EditInput label="During Working Hours" value={item.during} onChangeText={(v) => onChange({ ...item, during: v })} multiline />
      <EditInput label="After Working Hours" value={item.after} onChangeText={(v) => onChange({ ...item, after: v })} multiline />
    </PremiumCard>
  );
}

function EditInput({ label, value, onChangeText, multiline = false }: any) {
  const s=useResourceStyles();
  const {palette}=usePremiumAppearance();
  return (
    <View style={s.editField}>
      <Text style={s.editLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} multiline={multiline} style={[s.editInput, multiline && s.editInputMulti]} placeholder={label} placeholderTextColor={palette.secondary} />
    </View>
  );
}

function OwnerActions({ saving, onAdd, onSave }: any) {
  const s=useResourceStyles();
  const {palette, resolved}=usePremiumAppearance();
  return (
    <View style={s.ownerActions}>
      <TouchableOpacity style={s.smallBtn} onPress={onAdd}>
        <Ionicons name="add" size={17} color={colors.coral} />
        <Text style={s.smallBtnText}>Add</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.6 }]} onPress={onSave} disabled={saving}>
        {saving ? <ActivityIndicator color={resolved === 'dark' ? palette.onCoralAction : colors.navy} /> : <Text style={s.saveText}>Save</Text>}
      </TouchableOpacity>
    </View>
  );
}

function normalizeRows(rows: any[]) {
  return rows.map((row) => Array.isArray(row) ? row.map((cell) => String(cell || '')) : [String(row || '')]);
}

function parseSavedRows(data: any): string[][] {
  if (!data) return [];
  if (typeof data.rowsJson === 'string') {
    try {
      const parsed = JSON.parse(data.rowsJson);
      return Array.isArray(parsed) ? normalizeRows(parsed) : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(data.rows) ? normalizeRows(data.rows) : [];
}

function rowsToDirectory(rows: string[][]): DirectoryContact[] {
  const header = (rows[0] || []).map((cell) => String(cell || '').trim().toLowerCase());
  const structured = header.includes('section') && header.some((cell) => cell.includes('contact'));

  if (structured) {
    return rows.slice(1).map((row, index) => ({
      id: `contact_${index}_${String(row[1] || row[0] || '').replace(/\W+/g, '_')}`,
      section: String(row[0] || '').trim() || 'Other Services',
      name: String(row[1] || '').trim(),
      extension: String(row[2] || '').trim(),
      pager: String(row[3] || '').trim(),
      mobile: extractMobile(String(row[4] || '').trim()) || String(row[4] || '').trim(),
    })).filter((item) => item.section || item.name || item.extension || item.pager || item.mobile);
  }

  const contacts: DirectoryContact[] = [];
  let leftSection = 'RCA';
  let rightSection = 'RCA';

  rows.slice(1).forEach((row, index) => {
    const left = makeContact(row[0], row[1], row[2], leftSection, `l_${index}`);
    const right = makeContact(row[3], row[4], row[5], rightSection, `r_${index}`);

    if (isSectionRow(row[0], row[1], row[2])) leftSection = row[0].trim();
    else if (left) contacts.push(left);

    if (isSectionRow(row[3], row[4], row[5])) rightSection = row[3].trim();
    else if (right) contacts.push(right);
  });

  return contacts;
}

function makeContact(name: string, extension: string, pager: string, section: string, id: string): DirectoryContact | null {
  const cleanName = String(name || '').trim();
  const cleanExtension = String(extension || '').trim();
  const cleanPager = String(pager || '').trim();
  if (!cleanName && !cleanExtension && !cleanPager) return null;

  const mobileFromName = extractMobile(cleanName);
  const mobileFromPager = extractMobile(cleanPager);
  const mobile = mobileFromName || mobileFromPager;
  const displayName = cleanName.replace(/[-\s]*\+?9665\d{8}/g, '').replace(/[-\s]*05\d{8}/g, '').trim() || section;

  return {
    id,
    section,
    name: displayName,
    extension: cleanExtension,
    pager: mobileFromPager ? cleanPager.replace(mobileFromPager.replace(/^\+/, ''), '').trim() : cleanPager,
    mobile,
  };
}

function rowsToLeaveItems(rows: string[][]): LeaveItem[] {
  const grouped = new Map<string, LeaveItem>();
  rows.slice(1).forEach((row, index) => {
    const concern = String(row[0] || '').trim();
    const time = String(row[1] || '').toLowerCase();
    const action = String(row[2] || '').trim();
    if (!concern) return;
    const existing = grouped.get(concern) || { id: `leave_${index}`, concern, during: '', after: '' };
    if (time.includes('after')) existing.after = action;
    else existing.during = action;
    grouped.set(concern, existing);
  });
  return Array.from(grouped.values());
}

function directoryToRows(items: DirectoryContact[]) {
  const rows = [['Section', 'Contact Person', 'Extension No.', 'Pager & iPhone No.', 'Mobile']];
  items
    .filter((item) => item.section || item.name || item.extension || item.pager || item.mobile)
    .forEach((item) => rows.push([item.section, item.name, item.extension, item.pager, item.mobile]));
  return rows;
}

function leaveItemsToRows(items: LeaveItem[]) {
  const rows = [['Concern', 'Time', 'Staff Action']];
  items.forEach((item) => {
    rows.push([item.concern, 'During working hours', item.during]);
    rows.push([item.concern, 'After working hours', item.after]);
  });
  return rows;
}

function isSectionRow(name: string, extension: string, pager: string) {
  const value = String(name || '').trim();
  if (!value || extension || pager) return false;
  return /department|section|services|support|administration/i.test(value);
}

function extractMobile(value: string) {
  const match = String(value || '').match(/(?:\+?9665\d{8}|05\d{8})/);
  if (!match) return '';
  const raw = match[0];
  return raw.startsWith('+') ? raw : raw.startsWith('05') ? `+966${raw.slice(1)}` : `+${raw}`;
}

function formatPhone(number: string) {
  return number.replace(/^\+966/, '+966 ');
}

function contactSortPriority(item: DirectoryContact) {
  const text = `${item.name} ${item.section}`.toLowerCase();
  if (text.includes('director')) return 0;
  if (text.includes('chairperson')) return 1;
  if (/\bhead\b/.test(text)) return 2;
  if (text.includes('supervisor')) return 3;
  return 4;
}

function leaveIcon(concern: string) {
  const lower = concern.toLowerCase();
  if (lower.includes('sick')) return 'medkit-outline';
  if (lower.includes('emergency') || lower.includes('death')) return 'alert-circle-outline';
  if (lower.includes('exchange')) return 'swap-horizontal-outline';
  if (lower.includes('clinical')) return 'pulse-outline';
  return 'document-text-outline';
}

function useResourceStyles(){
  const {palette,resolved}=usePremiumAppearance();
  return React.useMemo(()=>adaptResourceAppearance(baseStyles,palette,resolved),[palette,resolved]);
}

const baseStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  journeyEditBtn: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  editBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 15, height: 52, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 12, ...shadow.soft },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  chips: { gap: 8, paddingBottom: 14 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  chipTextOn: { color: '#fff' },
  contactCard: { padding: 14, borderRadius: 18, marginBottom: 10 },
  contactTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  contactTextWrap: { flex: 1, minWidth: 0 },
  contactIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionText: { color: colors.coral, fontSize: 11, fontWeight: '900', lineHeight: 15, flexWrap: 'wrap' },
  contactName: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2, lineHeight: 20, flexShrink: 1, flexWrap: 'wrap' },
  infoGrid: { gap: 7, marginTop: 11 },
  infoPill: { backgroundColor: colors.cream2, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, alignSelf: 'flex-start', maxWidth: '100%' },
  infoLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', lineHeight: 13 },
  infoValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2, lineHeight: 18, flexWrap: 'wrap' },
  callBtn: { minHeight: 42, borderRadius: 15, backgroundColor: colors.sage, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 11, paddingHorizontal: 14, alignSelf: 'flex-start' },
  callText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  leaveIntro: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 14, ...shadow.soft },
  leaveIntroText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, flex: 1 },
  leaveHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  aboutStack: { gap: 2 },
  aboutHeroCard: { padding: 20, borderRadius: 24 },
  aboutHeroBadge: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  aboutHeroEyebrow: { color: colors.coral, fontSize: 12, fontWeight: '900', textTransform: 'uppercase', marginBottom: 6 },
  aboutHeroTitle: { color: colors.text, fontSize: 26, fontWeight: '900', lineHeight: 32 },
  aboutHeroSub: { color: colors.mutedText, fontSize: 14, fontWeight: '800', lineHeight: 21, marginTop: 6 },
  aboutPrimaryBlock: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.lightBorder },
  aboutPrimaryLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  aboutPrimaryValue: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 6, lineHeight: 24 },
  aboutSupportCard: { padding: 16 },
  aboutInfoCard: { padding: 16 },
  aboutRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aboutIcon: { width: 44, height: 44, borderRadius: 17, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  aboutCopy: { flex: 1, minWidth: 0 },
  aboutLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  aboutValue: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 3, lineHeight: 23 },
  aboutHint: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 18, marginTop: 6 },
  leaveIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  leaveTitle: { color: colors.text, fontSize: 17, fontWeight: '900', flex: 1 },
  actionBlock: { backgroundColor: colors.sageSoft, borderRadius: 18, padding: 13, marginTop: 9 },
  actionBlockNight: { backgroundColor: colors.purpleSoft },
  actionLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  actionValue: { color: colors.text, fontSize: 14, fontWeight: '900', lineHeight: 20, marginTop: 5 },
  editorHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  editorTitle: { color: colors.text, fontSize: 15, fontWeight: '900', flex: 1 },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(214,83,76,0.24)', paddingHorizontal: 10, paddingVertical: 8 },
  deleteText: { color: colors.red, fontSize: 12, fontWeight: '900' },
  editGrid: { flexDirection: 'row', gap: 10 },
  editField: { flex: 1, marginBottom: 10 },
  editLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginBottom: 6 },
  editInput: { minHeight: 48, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, color: colors.text, fontSize: 13, fontWeight: '800', paddingHorizontal: 12 },
  editInputMulti: { minHeight: 78, textAlignVertical: 'top', paddingTop: 11 },
  ownerActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 16 },
  smallBtn: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.coralSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  smallBtnText: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  saveBtn: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
});
