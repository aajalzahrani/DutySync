import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as MailComposer from 'expo-mail-composer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { calculatePersonnelDocumentViewerLayout, PERSONNEL_VIEWER_GEOMETRY } from './personnelDocumentViewerLayout';
import { personnelErrorMessage } from './personnelPresentation';

export type PersonnelDocumentPreviewPage = {
  pageNumber: number;
  width: number;
  height: number;
  contentType: string;
  byteSize: number;
  fileContentBase64: string;
};

export type PersonnelDocumentPreview = {
  fileName: string;
  pageCount: number;
  pages: PersonnelDocumentPreviewPage[];
};

export type PersonnelOriginalDocument = {
  fileName: string;
  contentType: string;
  byteSize: number;
  fileContentBase64: string;
};

type Props = {
  visible: boolean;
  title: string;
  submissionId: string;
  submissionKind: string;
  embedded?: boolean;
  onClose: () => void;
  loadPreview: () => Promise<PersonnelDocumentPreview>;
  loadOriginal: () => Promise<PersonnelOriginalDocument>;
  onShareCompleted?: (channel: 'email' | 'share') => void | Promise<void>;
};

const previewCache = new Map<string, PersonnelDocumentPreview>();

function safeCacheName(submissionId: string) {
  return String(submissionId || 'document').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'document';
}

function ViewerSurface(props: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cacheKey = `${props.submissionKind}:${props.submissionId}`;
  const requestSequenceRef = useRef(0);
  const loadPreviewRef = useRef(props.loadPreview);
  const loadOriginalRef = useRef(props.loadOriginal);
  const [preview, setPreview] = useState<PersonnelDocumentPreview | null>(() => previewCache.get(cacheKey) || null);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(!preview);
  const [action, setAction] = useState<'print' | 'email' | 'share' | ''>('');
  const [error, setError] = useState('');
  const layout = calculatePersonnelDocumentViewerLayout({ width, height, insets, errorVisible: !!error && !!preview });

  useEffect(() => {
    loadPreviewRef.current = props.loadPreview;
    loadOriginalRef.current = props.loadOriginal;
  }, [props.loadOriginal, props.loadPreview]);

  async function loadVisualPreview() {
    try {
      const value = await loadPreviewRef.current();
      const normalized = { ...value, pages: Array.isArray(value?.pages) ? value.pages : [] };
      if (!normalized.pages.length) throw new Error('The document preview has no pages.');
      return normalized;
    } catch (previewError) {
      const original = await loadOriginalRef.current();
      const contentType = String(original?.contentType || '').toLowerCase();
      if (!contentType.startsWith('image/') || !original?.fileContentBase64) throw previewError;
      return {
        fileName: original.fileName || 'document',
        pageCount: 1,
        pages: [{
          pageNumber: 1,
          width: 1200,
          height: 1200,
          contentType,
          byteSize: Number(original.byteSize || 0),
          fileContentBase64: original.fileContentBase64,
        }],
      };
    }
  }

  useEffect(() => {
    if (!props.visible) {
      requestSequenceRef.current += 1;
      setAction('');
      return;
    }
    const requestSequence = ++requestSequenceRef.current;
    const cached = previewCache.get(cacheKey) || null;
    setPreview(cached);
    setPageIndex(0);
    setZoom(1);
    setError('');
    setLoading(!cached);
    if (cached) return () => { requestSequenceRef.current += 1; };
    loadVisualPreview()
      .then((normalized) => {
        if (requestSequenceRef.current !== requestSequence) return;
        previewCache.set(cacheKey, normalized);
        setPreview(normalized);
      })
      .catch((loadError) => {
        if (requestSequenceRef.current === requestSequence) setError(personnelErrorMessage(loadError, 'The document preview could not be opened.'));
      })
      .finally(() => {
        if (requestSequenceRef.current === requestSequence) setLoading(false);
      });
    return () => { requestSequenceRef.current += 1; };
  }, [cacheKey, props.visible]);

  const page = preview?.pages?.[pageIndex] || null;
  const pageRatio = page?.width && page?.height ? page.height / page.width : 1.414;
  const fittedWidth = Math.min(layout.availablePreviewWidth, layout.availablePreviewHeight / pageRatio);
  const renderedWidth = fittedWidth * zoom;
  const renderedHeight = renderedWidth * pageRatio;
  const pageUri = useMemo(() => page ? `data:${page.contentType || 'image/jpeg'};base64,${page.fileContentBase64}` : '', [page]);

  async function originalDocumentFile() {
    const original = await props.loadOriginal();
    if (!FileSystem.cacheDirectory) throw new Error('Document storage is not available on this device.');
    const contentType = String(original.contentType || 'application/octet-stream').toLowerCase();
    const fileName = String(original.fileName || 'document');
    const namedExtension = (fileName.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || '').toLowerCase();
    const fallbackExtension = contentType === 'application/pdf' ? 'pdf' : contentType === 'image/png' ? 'png' : contentType === 'image/jpeg' ? 'jpg' : 'bin';
    const extension = namedExtension || fallbackExtension;
    const uri = `${FileSystem.cacheDirectory}dutysync-personnel-${safeCacheName(props.submissionId)}.${extension}`;
    await FileSystem.writeAsStringAsync(uri, original.fileContentBase64, { encoding: FileSystem.EncodingType.Base64 });
    return { uri, contentType };
  }

  async function runPrint() {
    if (action) return;
    try {
      setAction('print');
      setError('');
      const original = await originalDocumentFile();
      if (original.contentType !== 'application/pdf') throw new Error('Printing is available for PDF documents.');
      await Print.printAsync({ uri: original.uri });
    } catch (printError) {
      setError(personnelErrorMessage(printError, 'The document could not be printed.'));
    } finally {
      setAction('');
    }
  }

  async function recordShareActivity(channel: 'email' | 'share') {
    try {
      await props.onShareCompleted?.(channel);
    } catch (activityError) {
      console.log('Personnel document share activity error:', activityError);
      setError('The document was handed off successfully, but the activity could not be recorded.');
    }
  }

  async function runShare() {
    if (action) return;
    try {
      setAction('share');
      setError('');
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      const original = await originalDocumentFile();
      await Sharing.shareAsync(original.uri, {
        mimeType: original.contentType,
        ...(original.contentType === 'application/pdf' ? { UTI: 'com.adobe.pdf' } : {}),
        dialogTitle: props.title,
      });
      await recordShareActivity('share');
    } catch (shareError) {
      setError(personnelErrorMessage(shareError, 'The document could not be shared.'));
    } finally {
      setAction('');
    }
  }


  async function runEmail() {
    if (action) return;
    try {
      setAction('email');
      setError('');
      const original = await originalDocumentFile();
      if (await MailComposer.isAvailableAsync()) {
        const result: any = await MailComposer.composeAsync({
          recipients: [],
          subject: `DutySync Personnel - ${props.title || 'Document'}`,
          body: 'Attached is the selected Personnel File document.',
          attachments: [original.uri],
        });
        if (String(result?.status || '').toLowerCase() !== 'cancelled') await recordShareActivity('email');
        return;
      }
      if (!(await Sharing.isAvailableAsync())) throw new Error('Email sharing is not available on this device.');
      await Sharing.shareAsync(original.uri, { mimeType: original.contentType, dialogTitle: `Email ${props.title || 'document'}` });
      await recordShareActivity('share');
    } catch (emailError) {
      setError(personnelErrorMessage(emailError, 'The document could not be prepared for email.'));
    } finally {
      setAction('');
    }
  }

  function retry() {
    const requestSequence = ++requestSequenceRef.current;
    previewCache.delete(cacheKey);
    setPreview(null);
    setError('');
    setLoading(true);
    loadVisualPreview()
      .then((normalized) => {
        if (requestSequenceRef.current !== requestSequence) return;
        previewCache.set(cacheKey, normalized);
        setPreview(normalized);
      })
      .catch((loadError) => {
        if (requestSequenceRef.current === requestSequence) setError(personnelErrorMessage(loadError, 'The document preview could not be opened.'));
      })
      .finally(() => {
        if (requestSequenceRef.current === requestSequence) setLoading(false);
      });
  }

  return (
    <View style={[styles.safe, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar barStyle="light-content" backgroundColor="#101827" />
      <View style={[styles.toolbarShell, { height: layout.toolbar.height, paddingTop: insets.top + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap }]}>
        <View style={styles.toolbar}>
          <TouchableOpacity style={styles.iconButton} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Close document">
            <Ionicons name="close" size={23} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.titleCopy}>
            <Text style={styles.kicker}>DOCUMENT</Text>
            <Text style={styles.title} numberOfLines={1}>{props.title || preview?.fileName || 'Certificate'}</Text>
          </View>
          <TouchableOpacity style={styles.iconButton} onPress={() => { void runPrint(); }} disabled={!!action} accessibilityRole="button" accessibilityLabel="Print document">
            {action === 'print' ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="print-outline" size={21} color="#FFFFFF" />}
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconButton} onPress={() => { void runEmail(); }} disabled={!!action} accessibilityRole="button" accessibilityLabel="Email document">
            {action === 'email' ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="mail-outline" size={21} color="#FFFFFF" />}
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconButton} onPress={() => { void runShare(); }} disabled={!!action} accessibilityRole="button" accessibilityLabel="Share document">
            {action === 'share' ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="share-outline" size={21} color="#FFFFFF" />}
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.viewer}>
        {loading ? (
          <View style={styles.state}><ActivityIndicator size="large" color="#EF7D70" /><Text style={styles.stateText}>Opening document...</Text></View>
        ) : error && !preview ? (
          <View style={styles.state}><Ionicons name="document-outline" size={36} color="#FFFFFF" /><Text style={styles.stateTitle}>Document unavailable</Text><Text style={styles.stateText}>{error}</Text><TouchableOpacity style={styles.retryButton} onPress={retry}><Text style={styles.retryText}>Retry</Text></TouchableOpacity></View>
        ) : page ? (
          <ScrollView horizontal bounces={false} showsHorizontalScrollIndicator={zoom > 1} contentContainerStyle={styles.horizontalCanvas}>
            <ScrollView bounces={false} showsVerticalScrollIndicator={zoom > 1} contentContainerStyle={styles.verticalCanvas}>
              <Image source={{ uri: pageUri }} resizeMode="contain" style={{ width: renderedWidth, height: renderedHeight, backgroundColor: '#FFFFFF' }} />
            </ScrollView>
          </ScrollView>
        ) : (
          <View style={styles.state}><Text style={styles.stateText}>No preview is available for this document.</Text></View>
        )}
      </View>

      {!!error && !!preview && <View style={styles.errorStrip}><Ionicons name="alert-circle-outline" size={16} color="#FFD2CD" /><Text style={styles.errorStripText} numberOfLines={2}>{error}</Text></View>}

      <View style={[styles.footerShell, { height: layout.footer.height, paddingBottom: insets.bottom + PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap }]}>
        <View style={styles.footer}>
          <View style={styles.pageControls}>
            <TouchableOpacity style={styles.smallButton} disabled={pageIndex <= 0} onPress={() => { setPageIndex((value) => Math.max(0, value - 1)); setZoom(1); }}><Ionicons name="chevron-back" size={19} color={pageIndex <= 0 ? '#687383' : '#FFFFFF'} /></TouchableOpacity>
            <Text style={styles.pageText}>{preview?.pageCount ? `${pageIndex + 1} / ${preview.pageCount}` : '—'}</Text>
            <TouchableOpacity style={styles.smallButton} disabled={!preview || pageIndex >= preview.pages.length - 1} onPress={() => { setPageIndex((value) => Math.min((preview?.pages.length || 1) - 1, value + 1)); setZoom(1); }}><Ionicons name="chevron-forward" size={19} color={!preview || pageIndex >= preview.pages.length - 1 ? '#687383' : '#FFFFFF'} /></TouchableOpacity>
          </View>
          <View style={styles.zoomControls}>
            <TouchableOpacity style={styles.smallButton} disabled={zoom <= 1} onPress={() => setZoom((value) => Math.max(1, value - 0.5))}><Ionicons name="remove" size={19} color={zoom <= 1 ? '#687383' : '#FFFFFF'} /></TouchableOpacity>
            <Text style={styles.pageText}>{Math.round(zoom * 100)}%</Text>
            <TouchableOpacity style={styles.smallButton} disabled={zoom >= 2.5} onPress={() => setZoom((value) => Math.min(2.5, value + 0.5))}><Ionicons name="add" size={19} color={zoom >= 2.5 ? '#687383' : '#FFFFFF'} /></TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function PersonnelDocumentViewer(props: Props) {
  if (props.embedded) return props.visible ? <View style={styles.embedded}><ViewerSurface {...props} /></View> : null;
  return (
    <Modal visible={props.visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={props.onClose} statusBarTranslucent={Platform.OS === 'android'}>
      <ViewerSurface {...props} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#101827' },
  embedded: { ...StyleSheet.absoluteFillObject, zIndex: 50, backgroundColor: '#101827' },
  toolbarShell: { justifyContent: 'flex-end', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#364153' },
  toolbar: { height: 64, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconButton: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#202B3B' },
  titleCopy: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  kicker: { color: '#9AA7B8', fontSize: 9, fontWeight: '900' },
  title: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  viewer: { flex: 1, overflow: 'hidden' },
  horizontalCanvas: { minWidth: '100%', alignItems: 'center', justifyContent: 'center', padding: 12 },
  verticalCanvas: { minHeight: '100%', alignItems: 'center', justifyContent: 'center' },
  state: { flex: 1, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center', gap: 12 },
  stateTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  stateText: { color: '#B9C3D0', fontSize: 13, lineHeight: 19, fontWeight: '700', textAlign: 'center' },
  retryButton: { minHeight: 44, paddingHorizontal: 20, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EF7D70' },
  retryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  footerShell: { justifyContent: 'flex-start', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#364153' },
  footer: { height: 64, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  zoomControls: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  smallButton: { width: 42, height: 42, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#202B3B' },
  pageText: { minWidth: 48, color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  errorStrip: { height: 72, paddingHorizontal: 14, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#6F2F2B' },
  errorStripText: { flex: 1, color: '#FFF0EE', fontSize: 11, lineHeight: 16, fontWeight: '700' },
});
