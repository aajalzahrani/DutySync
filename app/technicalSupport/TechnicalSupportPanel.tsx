import { LinearGradient } from 'expo-linear-gradient';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import {
  createTechnicalSupportRequest,
  getTechnicalSupportAttachment,
  listMyTechnicalSupportRequests,
  listOwnerTechnicalSupportRequests,
  pickTechnicalSupportImage,
  setTechnicalSupportRequestStatus,
} from './technicalSupportService';
import type {
  TechnicalSupportAttachment,
  TechnicalSupportPickedImage,
  TechnicalSupportRequest,
  TechnicalSupportStatus,
} from './technicalSupportTypes';

const TITLE_MAX = 100;
const DESCRIPTION_MAX = 2000;

type Props = {
  mode: 'requester' | 'owner';
  initialRequestId?: string;
};

function formatDate(value: number) {
  if (!value) return 'Just now';
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusMeta(status: TechnicalSupportStatus) {
  if (status === 'solved') {
    return { label: 'Solved', icon: 'checkmark-circle-outline' as const, fg: '#26734D', bg: '#EAF7EF', border: '#CBE8D6' };
  }
  return { label: 'In Process', icon: 'time-outline' as const, fg: '#9A661A', bg: '#FFF6E6', border: '#EEDDB7' };
}

function friendlyError(error: any, fallback: string) {
  const text = String(error?.message || error || '').replace(/^Firebase:\s*/i, '').trim();
  if (/2 MB|JPG|PNG|short title|more detail/i.test(text)) return text;
  return fallback;
}

function SupportStatusPill({ status }: { status: TechnicalSupportStatus }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.technicalSupport);
  const s = appearance.styles;
  const meta = statusMeta(status);
  return (
    <View style={[s.statusPill, { backgroundColor: appearance.color(meta.bg, status === 'solved' ? 'successSoft' : 'warningSoft'), borderColor: appearance.color(meta.border, status === 'solved' ? 'success' : 'warning') }]}>
      <Ionicons name={meta.icon} size={14} color={appearance.color(meta.fg, status === 'solved' ? 'success' : 'warning')} />
      <Text style={[s.statusPillText, { color: appearance.color(meta.fg, status === 'solved' ? 'success' : 'warning') }]}>{meta.label}</Text>
    </View>
  );
}

function AttachmentModal({
  attachment,
  visible,
  onClose,
}: {
  attachment: TechnicalSupportAttachment | null;
  visible: boolean;
  onClose: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.technicalSupport);
  const s = appearance.styles;
  const uri = attachment?.base64
    ? `data:${attachment.contentType || 'image/jpeg'};base64,${attachment.base64}`
    : '';
  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={s.modalBackdrop}>
        <SafeAreaView style={s.modalSafe} edges={['top', 'bottom']}>
          <View style={s.modalHeader}>
            <View>
              <Text style={s.modalTitle}>Attached image</Text>
              <Text style={s.modalSubtitle} numberOfLines={1}>{attachment?.fileName || 'Screenshot'}</Text>
            </View>
            <TouchableOpacity style={s.modalClose} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close image">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={s.modalImageShell}>
            {uri ? <Image source={{ uri }} resizeMode="contain" style={s.modalImage} /> : null}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export default function TechnicalSupportPanel({ mode, initialRequestId = '' }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.technicalSupport);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 || fontScale > 1.18;
  const [requests, setRequests] = useState<TechnicalSupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState<TechnicalSupportPickedImage | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [changingId, setChangingId] = useState('');
  const [filter, setFilter] = useState<'all' | TechnicalSupportStatus>('all');
  const [attachment, setAttachment] = useState<TechnicalSupportAttachment | null>(null);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [loadingAttachmentId, setLoadingAttachmentId] = useState('');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    try {
      const next = mode === 'owner'
        ? await listOwnerTechnicalSupportRequests()
        : await listMyTechnicalSupportRequests();
      setRequests(next);
    } catch (error) {
      Alert.alert('Could not load requests', friendlyError(error, 'Please try again.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [mode]);

  useEffect(() => { void load(false); }, [load]);

  const counts = useMemo(() => ({
    total: requests.length,
    inProcess: requests.filter((item) => item.status === 'in_process').length,
    solved: requests.filter((item) => item.status === 'solved').length,
  }), [requests]);

  const visibleRequests = useMemo(() => requests.filter((item) => filter === 'all' || item.status === filter), [filter, requests]);

  async function chooseImage() {
    try {
      const picked = await pickTechnicalSupportImage();
      if (picked) setImage(picked);
    } catch (error) {
      Alert.alert('Image not added', friendlyError(error, 'Choose another image and try again.'));
    }
  }

  async function submit() {
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (cleanTitle.length < 4) {
      Alert.alert('Add a title', 'Use a short title that describes the issue.');
      return;
    }
    if (cleanDescription.length < 10) {
      Alert.alert('Add more detail', 'Tell us what happened and what you were trying to do.');
      return;
    }
    Keyboard.dismiss();
    setSubmitting(true);
    try {
      const created = await createTechnicalSupportRequest({ title: cleanTitle, description: cleanDescription, image });
      setRequests((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setTitle('');
      setDescription('');
      setImage(null);
      Alert.alert('Request sent', 'Your request is now In Process.');
    } catch (error) {
      Alert.alert('Could not send request', friendlyError(error, 'Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function openAttachment(item: TechnicalSupportRequest) {
    if (!item.hasAttachment || loadingAttachmentId) return;
    setLoadingAttachmentId(item.id);
    try {
      const next = await getTechnicalSupportAttachment(item.id, mode === 'owner');
      setAttachment(next);
      setAttachmentOpen(true);
    } catch (error) {
      Alert.alert('Could not open image', friendlyError(error, 'Please try again.'));
    } finally {
      setLoadingAttachmentId('');
    }
  }

  async function changeStatus(item: TechnicalSupportRequest, status: TechnicalSupportStatus) {
    if (changingId) return;
    setChangingId(item.id);
    try {
      const updated = await setTechnicalSupportRequestStatus(item.id, status);
      setRequests((current) => current.map((entry) => entry.id === item.id ? updated : entry));
    } catch (error) {
      Alert.alert('Could not update request', friendlyError(error, 'Please try again.'));
    } finally {
      setChangingId('');
    }
  }

  function renderRequestCard(item: TechnicalSupportRequest) {
    const highlighted = initialRequestId && item.id === initialRequestId;
    return (
      <View key={item.id} style={[s.requestCard, highlighted && s.requestCardHighlighted]}>
        <View style={s.requestTopRow}>
          <View style={s.requestHeadingCopy}>
            {mode === 'owner' ? <Text style={s.requestEmployee}>{item.requesterName} · ID {item.requesterEmployeeId}</Text> : null}
            <Text style={s.requestTitle}>{item.title}</Text>
          </View>
          <SupportStatusPill status={item.status} />
        </View>
        <Text style={s.requestDescription}>{item.description}</Text>
        <View style={s.requestMetaRow}>
          <View style={s.requestMetaItem}>
            <Ionicons name="calendar-outline" size={14} color={appearance.color(colors.mutedText, 'secondary')} />
            <Text style={s.requestMetaText}>{formatDate(item.createdAtMs)}</Text>
          </View>
          {item.hasAttachment ? (
            <TouchableOpacity
              style={s.attachmentButton}
              onPress={() => void openAttachment(item)}
              disabled={loadingAttachmentId === item.id}
              accessibilityRole="button"
              accessibilityLabel="Open attached image"
            >
              {loadingAttachmentId === item.id
                ? <ActivityIndicator size="small" color={appearance.color(colors.navy, 'text')} />
                : <Ionicons name="image-outline" size={15} color={appearance.color(colors.navy, 'text')} />}
              <Text style={s.attachmentButtonText}>Image</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {mode === 'owner' ? (
          <View style={s.ownerActionRow}>
            {item.status === 'in_process' ? (
              <TouchableOpacity
                style={[s.primaryMiniButton, changingId === item.id && s.buttonDisabled]}
                onPress={() => void changeStatus(item, 'solved')}
                disabled={Boolean(changingId)}
                accessibilityRole="button"
                accessibilityLabel="Mark request as solved"
              >
                {changingId === item.id ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="checkmark" size={17} color="#FFFFFF" />}
                <Text style={s.primaryMiniButtonText}>Mark as Solved</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[s.secondaryMiniButton, changingId === item.id && s.buttonDisabled]}
                onPress={() => void changeStatus(item, 'in_process')}
                disabled={Boolean(changingId)}
                accessibilityRole="button"
                accessibilityLabel="Reopen request"
              >
                {changingId === item.id ? <ActivityIndicator size="small" color={appearance.color(colors.navy, 'text')} /> : <Ionicons name="refresh" size={17} color={appearance.color(colors.navy, 'text')} />}
                <Text style={s.secondaryMiniButtonText}>Reopen</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={s.loadingCard}>
        <ActivityIndicator color={appearance.color(colors.coral, 'accent')} />
        <Text style={s.loadingText}>Loading support requests…</Text>
      </View>
    );
  }

  return (
    <View style={s.root}>
      {mode === 'requester' ? (
        <>
          <LinearGradient colors={['#102A4A', '#123B55', '#175968']} style={s.introCard}>
            <View style={s.introGlow} />
            <View style={[s.introRow, compact && s.introRowCompact]}>
              <View style={s.introCopy}>
                <Text style={s.introKicker}>DUTYSYNC SUPPORT</Text>
                <Text style={s.introTitle}>Tell us what went wrong</Text>
                <Text style={s.introText}>For technical issues related to DutySync only.</Text>
              </View>
              <View style={s.introIconShell}>
                <Ionicons name="chatbubble-ellipses-outline" size={28} color="#D8F4F2" />
              </View>
            </View>
          </LinearGradient>

          <View style={s.formCard}>
            <View style={s.fieldHeader}><Text style={s.fieldLabel}>Issue title</Text><Text style={s.counter}>{title.length}/{TITLE_MAX}</Text></View>
            <TextInput
              value={title}
              onChangeText={(value) => setTitle(value.slice(0, TITLE_MAX))}
              placeholder="Example: I cannot open my schedule"
              placeholderTextColor={appearance.color('#8794A7', 'placeholder')}
              style={s.titleInput}
              returnKeyType="next"
              autoCapitalize="sentences"
              maxLength={TITLE_MAX}
              accessibilityLabel="Issue title"
            />

            <View style={[s.fieldHeader, { marginTop: 14 }]}><Text style={s.fieldLabel}>What happened?</Text><Text style={s.counter}>{description.length}/{DESCRIPTION_MAX}</Text></View>
            <TextInput
              value={description}
              onChangeText={(value) => setDescription(value.slice(0, DESCRIPTION_MAX))}
              placeholder="Describe what you were trying to do and what happened."
              placeholderTextColor={appearance.color('#8794A7', 'placeholder')}
              style={s.descriptionInput}
              multiline
              textAlignVertical="top"
              maxLength={DESCRIPTION_MAX}
              accessibilityLabel="Issue description"
            />

            {image ? (
              <View style={s.imagePreviewRow}>
                <Image source={{ uri: image.uri }} style={s.imagePreview} />
                <View style={s.imagePreviewCopy}>
                  <Text style={s.imagePreviewTitle} numberOfLines={1}>Image attached</Text>
                  <Text style={s.imagePreviewMeta}>{Math.max(1, Math.ceil(image.byteSize / 1024))} KB · max 2 MB</Text>
                </View>
                <TouchableOpacity style={s.removeImageButton} onPress={() => setImage(null)} accessibilityRole="button" accessibilityLabel="Remove attached image">
                  <Ionicons name="close" size={18} color={appearance.color(colors.coral, 'accent')} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={s.imagePickerButton} onPress={() => void chooseImage()} accessibilityRole="button" accessibilityLabel="Attach one image">
                <View style={s.imagePickerIcon}><Ionicons name="image-outline" size={20} color={appearance.color(colors.navy, 'text')} /></View>
                <View style={s.imagePickerCopy}>
                  <Text style={s.imagePickerTitle}>Attach an image</Text>
                  <Text style={s.imagePickerSubtitle}>Optional · one image up to 2 MB</Text>
                </View>
                <Ionicons name="add" size={20} color={appearance.color(colors.navy, 'text')} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[s.submitButton, submitting && s.buttonDisabled]}
              onPress={() => void submit()}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Send support request"
            >
              {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="paper-plane-outline" size={18} color="#FFFFFF" />}
              <Text style={s.submitButtonText}>{submitting ? 'Sending…' : 'Send Request'}</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <>
          <LinearGradient colors={['#071C38', '#263A4A', '#6A4C20']} style={s.ownerSummary}>
            <View style={s.ownerSummaryTop}>
              <View>
                <Text style={s.ownerSummaryKicker}>OWNER SUPPORT DESK</Text>
                <Text style={s.ownerSummaryTitle}>Technical Support</Text>
                <Text style={s.ownerSummarySubtitle}>Review requests and close resolved issues.</Text>
              </View>
              <TouchableOpacity style={s.ownerRefreshButton} onPress={() => void load(true)} disabled={refreshing} accessibilityRole="button" accessibilityLabel="Refresh support requests">
                {refreshing ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="refresh" size={20} color="#FFFFFF" />}
              </TouchableOpacity>
            </View>
            <View style={[s.statsRow, compact && s.statsRowCompact]}>
              <View style={s.statCard}><Text style={s.statValue}>{counts.total}</Text><Text style={s.statLabel}>Total</Text></View>
              <View style={s.statCard}><Text style={s.statValue}>{counts.inProcess}</Text><Text style={s.statLabel}>In Process</Text></View>
              <View style={s.statCard}><Text style={s.statValue}>{counts.solved}</Text><Text style={s.statLabel}>Solved</Text></View>
            </View>
          </LinearGradient>

          <View style={s.filterRow}>
            {([
              ['all', 'All'],
              ['in_process', 'In Process'],
              ['solved', 'Solved'],
            ] as const).map(([key, label]) => (
              <TouchableOpacity key={key} style={[s.filterPill, filter === key && s.filterPillActive]} onPress={() => setFilter(key)} accessibilityRole="button" accessibilityState={{ selected: filter === key }}>
                <Text style={[s.filterPillText, filter === key && s.filterPillTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      <View style={s.listHeader}>
        <View>
          <Text style={s.listTitle}>{mode === 'owner' ? 'Support requests' : 'My requests'}</Text>
          <Text style={s.listSubtitle}>{mode === 'owner' ? 'Newest requests appear first.' : 'Track your recent technical support requests.'}</Text>
        </View>
        {mode === 'requester' ? (
          <TouchableOpacity style={s.refreshInline} onPress={() => void load(true)} disabled={refreshing} accessibilityRole="button" accessibilityLabel="Refresh my requests">
            {refreshing ? <ActivityIndicator size="small" color={appearance.color(colors.navy, 'text')} /> : <Ionicons name="refresh" size={18} color={appearance.color(colors.navy, 'text')} />}
          </TouchableOpacity>
        ) : null}
      </View>

      {visibleRequests.length ? visibleRequests.map(renderRequestCard) : (
        <View style={s.emptyCard}>
          <View style={s.emptyIcon}><Ionicons name="chatbubble-outline" size={24} color={appearance.color(colors.mutedText, 'secondary')} /></View>
          <Text style={s.emptyTitle}>{mode === 'owner' ? 'No requests in this view' : 'No support requests yet'}</Text>
          <Text style={s.emptyText}>{mode === 'owner' ? 'Try another status filter.' : 'New requests will appear here after you send them.'}</Text>
        </View>
      )}

      <AttachmentModal
        attachment={attachment}
        visible={attachmentOpen}
        onClose={() => { setAttachmentOpen(false); setAttachment(null); }}
      />
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  root: { gap: 12 },
  loadingCard: { minHeight: 180, borderRadius: 24, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', gap: 10, ...shadow.soft },
  loadingText: { color: colors.mutedText, fontSize: 13, fontWeight: '700' },
  introCard: { borderRadius: 25, padding: 18, overflow: 'hidden', ...shadow.soft },
  introGlow: { position: 'absolute', width: 190, height: 190, borderRadius: 95, right: -70, top: -80, backgroundColor: 'rgba(116,226,213,0.14)' },
  introRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  introRowCompact: { alignItems: 'flex-start' },
  introCopy: { flex: 1, minWidth: 0 },
  introKicker: { color: '#A8DDD8', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.1 },
  introTitle: { color: '#FFFFFF', fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 5 },
  introText: { color: '#D6E8EA', fontSize: 13.5, lineHeight: 19, fontWeight: '600', marginTop: 6 },
  introIconShell: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  formCard: { borderRadius: 25, padding: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)', ...shadow.soft },
  fieldHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 7 },
  fieldLabel: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  counter: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  titleInput: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#DCE4EE', backgroundColor: '#F8FAFC', paddingHorizontal: 14, color: colors.text, fontSize: 15, fontWeight: '700' },
  descriptionInput: { minHeight: 132, borderRadius: 18, borderWidth: 1, borderColor: '#DCE4EE', backgroundColor: '#F8FAFC', paddingHorizontal: 14, paddingVertical: 12, color: colors.text, fontSize: 14.5, lineHeight: 21, fontWeight: '600' },
  imagePickerButton: { minHeight: 68, marginTop: 14, borderRadius: 18, borderWidth: 1, borderColor: '#D8E4EF', backgroundColor: '#F3F7FB', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  imagePickerIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#E5EEF8', alignItems: 'center', justifyContent: 'center' },
  imagePickerCopy: { flex: 1, minWidth: 0 },
  imagePickerTitle: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  imagePickerSubtitle: { color: colors.mutedText, fontSize: 12, lineHeight: 16, fontWeight: '600', marginTop: 2 },
  imagePreviewRow: { minHeight: 76, marginTop: 14, borderRadius: 18, borderWidth: 1, borderColor: '#D8E4EF', backgroundColor: '#F3F7FB', padding: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  imagePreview: { width: 58, height: 58, borderRadius: 13, backgroundColor: '#E8EDF3' },
  imagePreviewCopy: { flex: 1, minWidth: 0 },
  imagePreviewTitle: { color: colors.navy, fontSize: 13.5, fontWeight: '900' },
  imagePreviewMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 3 },
  removeImageButton: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EB' },
  submitButton: { minHeight: 54, marginTop: 16, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, ...shadow.soft },
  submitButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  buttonDisabled: { opacity: 0.58 },
  ownerSummary: { borderRadius: 26, padding: 18, overflow: 'hidden', ...shadow.soft },
  ownerSummaryTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  ownerSummaryKicker: { color: '#F0CE8B', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.1 },
  ownerSummaryTitle: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 4 },
  ownerSummarySubtitle: { color: '#E6E0D4', fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 5 },
  ownerRefreshButton: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  statsRowCompact: { gap: 6 },
  statCard: { flex: 1, minWidth: 0, minHeight: 69, borderRadius: 17, padding: 10, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  statValue: { color: '#FFFFFF', fontSize: 21, fontWeight: '900' },
  statLabel: { color: '#E9E1D5', fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 4 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterPill: { minHeight: 38, borderRadius: 19, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F4F8', borderWidth: 1, borderColor: '#E0E6ED' },
  filterPillActive: { backgroundColor: '#102A4A', borderColor: '#102A4A' },
  filterPillText: { color: colors.navy, fontSize: 12.5, fontWeight: '800' },
  filterPillTextActive: { color: '#FFFFFF' },
  listHeader: { marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  listTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  listSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '600', marginTop: 3 },
  refreshInline: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF3F8' },
  requestCard: { borderRadius: 22, padding: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)', ...shadow.soft },
  requestCardHighlighted: { borderWidth: 2, borderColor: '#5D8DCA', backgroundColor: '#FBFDFF' },
  requestTopRow: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 },
  requestHeadingCopy: { flex: 1, minWidth: 0 },
  requestEmployee: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginBottom: 4 },
  requestTitle: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  requestDescription: { color: '#415066', fontSize: 13.5, lineHeight: 20, fontWeight: '600', marginTop: 9 },
  statusPill: { minHeight: 30, borderRadius: 15, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1 },
  statusPillText: { fontSize: 10.5, fontWeight: '900' },
  requestMetaRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  requestMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  requestMetaText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  attachmentButton: { minHeight: 32, borderRadius: 12, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#EEF3F8' },
  attachmentButtonText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  ownerActionRow: { marginTop: 13, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', alignItems: 'flex-end' },
  primaryMiniButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#287653' },
  primaryMiniButtonText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  secondaryMiniButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#EEF3F8' },
  secondaryMiniButtonText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  emptyCard: { minHeight: 150, borderRadius: 22, padding: 18, backgroundColor: '#F7F9FC', borderWidth: 1, borderColor: '#E4E9F0', alignItems: 'center', justifyContent: 'center' },
  emptyIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: '#EDF1F5', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 9 },
  emptyText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '600', textAlign: 'center', marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(3,13,25,0.94)' },
  modalSafe: { flex: 1, paddingHorizontal: 14 },
  modalHeader: { minHeight: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  modalTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  modalSubtitle: { color: '#C8D1DC', fontSize: 11.5, fontWeight: '600', marginTop: 2, maxWidth: 260 },
  modalClose: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  modalImageShell: { flex: 1, marginBottom: 12, borderRadius: 22, overflow: 'hidden', backgroundColor: '#0D1723' },
  modalImage: { width: '100%', height: '100%' },
});
