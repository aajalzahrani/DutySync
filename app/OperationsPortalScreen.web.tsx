import React, { Suspense, memo, useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from './icons/DutySyncIonicons';

import { useAppSession } from './session/AppSessionContext';
import { hasPortalCapability, resolvePortalAccess } from './portal/portalCapabilities';
import { PORTAL_MODULES, portalModuleByKey, type PortalModuleDefinition } from './portal/portalModuleRegistry';
import { portalComponentFor } from './portal/portalModuleComponentCache';
import { PortalPresentationProvider } from './portal/PortalPresentationContext';
import { PortalIconButton, PortalStatusBadge } from './portal/ui/PortalPrimitives';
import { portalTheme, usePortalStyles, type PortalTheme, portalViewportForWidth } from './portal/ui/portalTheme';

const sectionOrder: PortalModuleDefinition['section'][] = ['Operations', 'People', 'Services', 'Owner'];

function AccessState({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return (
    <View style={styles.stateScreen}>
      <View style={styles.stateIcon}><Ionicons name="shield-checkmark-outline" size={28} color={portalTheme.colors.iconPrimary} /></View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {action}
    </View>
  );
}

const PortalModuleHost = memo(function PortalModuleHost({ module, navigation, session }: { module: PortalModuleDefinition; navigation: any; session: any }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const ModuleComponent = portalComponentFor(module);
  return (
    <Suspense fallback={<View style={styles.moduleLoading}><ActivityIndicator color={portalTheme.colors.coral} /><Text style={styles.moduleLoadingText}>Loading {module.title}</Text></View>}>
      <ModuleComponent module={module} navigation={navigation} session={session} />
    </Suspense>
  );
});

export default function OperationsPortalScreen({ navigation, route }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const session = useAppSession();
  const { width } = useWindowDimensions();
  const viewport = portalViewportForWidth(width);
  const narrow = viewport === 'narrow';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  // dutysync-portal-clean-user-query
  useEffect(() => {
    const webLocation = globalThis.location;
    const webHistory = globalThis.history;

    if (!webLocation || !webHistory) return;

    const url = new URL(webLocation.href);

    if (!url.searchParams.has('user')) return;

    url.searchParams.delete('user');

    const cleanUrl =
      url.pathname +
      (url.search ? url.search : '') +
      (url.hash ? url.hash : '');

    webHistory.replaceState(
      webHistory.state,
      '',
      cleanUrl,
    );
  }, []);

  const access = useMemo(() => resolvePortalAccess(session.viewerCanonicalRole), [session.viewerCanonicalRole]);
  const authorizedModules = useMemo(
    () => PORTAL_MODULES.filter((module) => hasPortalCapability(access, module.capability)),
    [access],
  );
  const activeModule = portalModuleByKey(route?.params?.module || 'dashboard');
  const roleLabel = access.role === 'line_manager' ? 'Line Manager' : access.role === 'operation' ? 'Operation' : 'Owner';
  const scopeLabel = access.role === 'line_manager' ? 'Managed employees' : 'Organization';

  useEffect(() => {
    try {
      setSidebarCollapsed(globalThis.localStorage?.getItem('dutysync.portal.sidebarCollapsed') === 'true');
    } catch {}
  }, []);

  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);

  if (session.verificationStatus === 'loading') {
    return <AccessState title="Verifying access" message="Checking your DutySync account." action={<ActivityIndicator color={portalTheme.colors.coral} style={{ marginTop: 18 }} />} />;
  }
  if (session.verificationStatus === 'signed_out') {
    return <AccessState title="Sign in required" message="Sign in with an authorized DutySync account." action={<Pressable style={styles.stateButton} onPress={() => navigation.replace('Login')}><Text style={styles.stateButtonText}>Go to Sign In</Text></Pressable>} />;
  }
  if (session.isDemo || session.verificationStatus !== 'verified' || !session.effectiveAccess?.allowed || !access.canEnterPortal) {
    return <AccessState title="Access denied" message="Your verified account does not have access to the Operational Portal." action={<Pressable style={styles.stateButton} onPress={() => void session.signOutSafely()}><Text style={styles.stateButtonText}>Sign Out</Text></Pressable>} />;
  }
  if (!activeModule || !hasPortalCapability(access, activeModule.capability)) {
    return <AccessState title="Page unavailable" message="This module is not available for your account." action={<Pressable style={styles.stateButton} onPress={() => navigation.replace('OperationsPortal', { module: 'dashboard' })}><Text style={styles.stateButtonText}>Open Dashboard</Text></Pressable>} />;
  }

  const term = search.trim().toLowerCase();
  const filteredModules = authorizedModules.filter((module) => !term || module.title.toLowerCase().includes(term) || module.searchKeywords.some((keyword) => keyword.includes(term)));
  const groupedModules = sectionOrder.map((section) => ({ section, modules: filteredModules.filter((module) => module.section === section) })).filter((group) => group.modules.length);
  const sidebarVisible = !narrow || drawerOpen;
  const collapsed = !narrow && sidebarCollapsed;

  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { globalThis.localStorage?.setItem('dutysync.portal.sidebarCollapsed', String(next)); } catch {}
  }

  return (
    <PortalPresentationProvider viewport={viewport} currentModule={activeModule.key} roleLabel={roleLabel} scopeLabel={scopeLabel}>
      <View style={styles.root}>
        {narrow && drawerOpen ? <Pressable accessibilityLabel="Close navigation" style={styles.backdrop} onPress={() => setDrawerOpen(false)} /> : null}
        {sidebarVisible ? (
          <View style={[styles.sidebar, collapsed && styles.sidebarCollapsed, narrow && styles.sidebarOverlay]}>
            <View style={styles.brandRow}>
              <View style={styles.brandMark}><Text style={styles.brandMarkText}>DS</Text></View>
              {!collapsed ? <View style={styles.brandCopy}><Text style={styles.brand}>DutySync</Text><Text style={styles.brandSub}>Operational Portal</Text></View> : null}
              {narrow ? <PortalIconButton label="Close navigation" icon="close" onPress={() => setDrawerOpen(false)} /> : null}
            </View>
            {!collapsed ? (
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={17} color={portalTheme.colors.muted} />
                <TextInput accessibilityLabel="Search portal modules" value={search} onChangeText={setSearch} placeholder="Search modules" placeholderTextColor={portalTheme.colors.muted} style={styles.searchInput} />
              </View>
            ) : null}
            <ScrollView contentContainerStyle={styles.navList} showsVerticalScrollIndicator={false}>
              {groupedModules.map((group) => (
                <View key={group.section} style={styles.navGroup}>
                  {!collapsed ? <Text style={styles.navGroupLabel}>{group.section.toUpperCase()}</Text> : null}
                  {group.modules.map((module) => {
                    const selected = activeModule.key === module.key;
                    return (
                      <Pressable
                        key={module.key}
                        accessibilityRole="link"
                        accessibilityLabel={collapsed ? module.title : undefined}
                        accessibilityState={{ selected }}
                        style={({ hovered, focused, pressed }: any) => [styles.navItem, collapsed && styles.navItemCollapsed, selected && styles.navItemActive, hovered && styles.navItemHover, focused && styles.focused, pressed && styles.pressed]}
                        onPress={() => {
                          navigation.navigate('OperationsPortal', { module: module.key });
                          setDrawerOpen(false);
                        }}
                      >
                        <Ionicons name={module.icon as any} size={19} color={selected ? portalTheme.colors.coral : portalTheme.colors.muted} />
                        {!collapsed ? <Text numberOfLines={1} style={[styles.navText, selected && styles.navTextActive]}>{module.title}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
            {!narrow ? (
              <Pressable accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand navigation' : 'Collapse navigation'} onPress={toggleSidebar} style={styles.collapseButton}>
                <Ionicons name={collapsed ? 'chevron-forward' : 'chevron-back'} size={17} color={portalTheme.colors.muted} />
                {!collapsed ? <Text style={styles.collapseText}>Collapse</Text> : null}
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View style={styles.main}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              {narrow ? <PortalIconButton label="Open navigation" icon="menu" onPress={() => setDrawerOpen(true)} /> : null}
              <View style={styles.titleCopy}>
                <Text style={styles.breadcrumb}>Operational Portal / {activeModule.title}</Text>
                <Text numberOfLines={1} style={styles.headerTitle}>{activeModule.title}</Text>
              </View>
            </View>
            <View style={styles.headerActions}>
              {viewport !== 'narrow' ? <PortalStatusBadge label={roleLabel} tone="neutral" /> : null}
              {access.role === 'line_manager' && viewport !== 'narrow' ? <PortalStatusBadge label={scopeLabel} tone="warning" /> : null}
              <View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open account menu"
                  accessibilityState={{ expanded: accountMenuOpen }}
                  onPress={() => setAccountMenuOpen((current) => !current)}
                  style={({ hovered, focused, pressed }: any) => [styles.accountButton, hovered && styles.navItemHover, focused && styles.focused, pressed && styles.pressed]}
                >
                  <View style={styles.avatar}><Text style={styles.avatarText}>{initialsFor(session.currentUser)}</Text></View>
                  {viewport !== 'narrow' ? <Ionicons name="chevron-down" size={15} color={portalTheme.colors.muted} /> : null}
                </Pressable>
                {accountMenuOpen ? (
                  <View style={styles.accountMenu}>
                    <Text numberOfLines={1} style={styles.accountName}>{session.currentUser?.fullName || session.currentUser?.employeeName || 'DutySync user'}</Text>
                    <Text style={styles.accountMeta}>{roleLabel} · {scopeLabel}</Text>
                    <View style={styles.menuDivider} />
                    <Pressable accessibilityRole="button" style={styles.menuAction} onPress={() => void session.signOutSafely()}>
                      <Ionicons name="log-out-outline" size={17} color={portalTheme.colors.danger} />
                      <Text style={styles.signOutText}>Sign Out</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          <View style={styles.pageScroll}>
            <View style={styles.pageContent}>
              <PortalModuleHost module={activeModule} navigation={navigation} session={session} />
            </View>
          </View>
        </View>
      </View>
    </PortalPresentationProvider>
  );
}

function initialsFor(user: any) {
  const name = String(user?.fullName || user?.employeeName || 'DutySync User').trim();
  return name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('') || 'DS';
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: portalTheme.colors.canvas },
  sidebar: {
    width: portalTheme.layout.sidebarWidth,
    backgroundColor: portalTheme.colors.navyDeep,
    borderRightWidth: 1,
    borderRightColor: '#173456',
    paddingHorizontal: 12,
    paddingVertical: 14,
    zIndex: portalTheme.zIndex.sidebar,
  },
  sidebarCollapsed: { width: portalTheme.layout.sidebarCollapsedWidth, paddingHorizontal: 9 },
  sidebarOverlay: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 286, ...portalTheme.shadows.elevated },
  backdrop: { ...StyleSheet.absoluteFillObject, zIndex: portalTheme.zIndex.backdrop, backgroundColor: 'rgba(3,19,38,0.48)' },
  brandRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 3 },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: portalTheme.colors.coral,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    ...portalTheme.shadows.soft,
  },
  brandMarkText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  brandCopy: { minWidth: 0, flex: 1 },
  brand: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  brandSub: { color: '#9FB0C7', fontSize: 10, fontWeight: '700', marginTop: 1 },
  searchBox: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0A294B',
    borderWidth: 1,
    borderColor: '#234566',
    borderRadius: portalTheme.radius.md,
    paddingHorizontal: 10,
    marginTop: 14,
  },
  searchInput: { flex: 1, color: '#FFFFFF', fontSize: 13, outlineStyle: 'none' } as any,
  navList: { paddingVertical: 14, gap: 13 },
  navGroup: { gap: 3 },
  navGroupLabel: { color: '#8297B2', fontSize: 9, lineHeight: 13, fontWeight: '900', paddingHorizontal: 10, marginBottom: 4 },
  navItem: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: portalTheme.radius.md,
    borderLeftWidth: 3,
    borderLeftColor: 'transparent',
    paddingHorizontal: 9,
  },
  navItemCollapsed: { justifyContent: 'center', paddingHorizontal: 0 },
  navItemActive: { backgroundColor: '#11385E', borderLeftColor: portalTheme.colors.coral },
  navItemHover: { backgroundColor: '#0E3155' },
  navText: { flex: 1, color: '#B8C5D5', fontSize: 13, fontWeight: '700' },
  navTextActive: { color: '#FFFFFF', fontWeight: '900' },
  collapseButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderTopWidth: 1, borderTopColor: '#1D3D60' },
  collapseText: { color: '#9FB0C7', fontSize: 12, fontWeight: '800' },
  main: { flex: 1, minWidth: 0 },
  header: {
    minHeight: portalTheme.layout.headerHeight,
    zIndex: portalTheme.zIndex.header,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    backgroundColor: portalTheme.colors.headerSurface,
    borderBottomWidth: 1,
    borderBottomColor: portalTheme.colors.border,
    paddingHorizontal: 20,
  },
  headerLeft: { minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleCopy: { minWidth: 0, flex: 1 },
  breadcrumb: { color: portalTheme.colors.muted, fontSize: 10, fontWeight: '700' },
  headerTitle: { color: portalTheme.colors.textStrong, fontSize: 18, fontWeight: '900', marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accountButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: portalTheme.radius.md,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    backgroundColor: portalTheme.colors.surface,
    paddingHorizontal: 5,
  },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.navy },
  avatarText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  accountMenu: {
    position: 'absolute',
    top: 46,
    right: 0,
    width: 236,
    zIndex: portalTheme.zIndex.feedback,
    backgroundColor: portalTheme.colors.surface,
    borderWidth: 1,
    borderColor: portalTheme.colors.border,
    borderRadius: portalTheme.radius.lg,
    padding: 13,
    ...portalTheme.shadows.elevated,
  },
  accountName: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '900' },
  accountMeta: { color: portalTheme.colors.muted, fontSize: 11, fontWeight: '700', marginTop: 3 },
  menuDivider: { height: 1, backgroundColor: portalTheme.colors.border, marginVertical: 10 },
  menuAction: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 },
  signOutText: { color: portalTheme.colors.danger, fontSize: 12, fontWeight: '900' },
  pageScroll: { flex: 1, minHeight: 0, backgroundColor: portalTheme.colors.canvas },
  pageContent: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    maxWidth: portalTheme.layout.pageMaxWidth,
    alignSelf: 'center',
    padding: portalTheme.layout.pagePadding,
  },
  moduleLoading: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 10 },
  moduleLoadingText: { color: portalTheme.colors.muted, fontSize: 13, fontWeight: '700' },
  stateScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: portalTheme.colors.canvas },
  stateIcon: { width: 56, height: 56, borderRadius: portalTheme.radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft, ...portalTheme.shadows.soft },
  stateTitle: { color: portalTheme.colors.text, fontSize: 24, fontWeight: '900', marginTop: 18, textAlign: 'center' },
  stateMessage: { color: portalTheme.colors.muted, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  stateButton: { minHeight: 42, justifyContent: 'center', backgroundColor: portalTheme.colors.navy, borderRadius: portalTheme.radius.md, paddingHorizontal: 18, marginTop: 20, ...portalTheme.shadows.soft },
  stateButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.84 },
});
const styles = createPortalStyles(portalTheme);
