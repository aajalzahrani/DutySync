import React, { Suspense, memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppSession } from './session/AppSessionContext';
import { hasPortalCapability, resolvePortalAccess } from './portal/portalCapabilities';
import { PORTAL_MODULES, portalModuleByKey, type PortalModuleDefinition } from './portal/portalModuleRegistry';
import { portalComponentFor } from './portal/portalModuleComponentCache';
import { PortalPresentationProvider } from './portal/PortalPresentationContext';
import { PortalIconButton, PortalStatusBadge } from './portal/ui/PortalPrimitives';
import { portalTheme, portalViewportForWidth } from './portal/ui/portalTheme';

const sectionOrder: PortalModuleDefinition['section'][] = ['Operations', 'People', 'Services', 'Owner'];

function AccessState({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return (
    <View style={styles.stateScreen}>
      <View style={styles.stateIcon}><Ionicons name="shield-checkmark-outline" size={28} color={portalTheme.colors.navy} /></View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {action}
    </View>
  );
}

const PortalModuleHost = memo(function PortalModuleHost({ module, navigation, session }: { module: PortalModuleDefinition; navigation: any; session: any }) {
  const ModuleComponent = portalComponentFor(module);
  return (
    <Suspense fallback={<View style={styles.moduleLoading}><ActivityIndicator color={portalTheme.colors.coral} /><Text style={styles.moduleLoadingText}>Loading {module.title}</Text></View>}>
      <ModuleComponent module={module} navigation={navigation} session={session} />
    </Suspense>
  );
});

export default function OperationsPortalScreen({ navigation, route }: any) {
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

  const access = useMemo(() => resolvePortalAccess(session.canonicalRole), [session.canonicalRole]);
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

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: portalTheme.colors.canvas },
  sidebar: { width: 264, backgroundColor: portalTheme.colors.navy, borderRightWidth: 1, borderRightColor: portalTheme.colors.navyRaised, paddingHorizontal: 12, paddingVertical: 16, zIndex: portalTheme.zIndex.sidebar },
  sidebarCollapsed: { width: 72, paddingHorizontal: 9 },
  sidebarOverlay: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 286, shadowColor: '#000000', shadowOpacity: 0.24, shadowRadius: 24, shadowOffset: { width: 8, height: 0 } },
  backdrop: { ...StyleSheet.absoluteFillObject, zIndex: portalTheme.zIndex.backdrop, backgroundColor: 'rgba(6,27,53,0.42)' },
  brandRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 3 },
  brandMark: { width: 40, height: 40, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coral },
  brandMarkText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  brandCopy: { minWidth: 0, flex: 1 },
  brand: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  brandSub: { color: '#AEBBD0', fontSize: 11, fontWeight: '700', marginTop: 1 },
  searchBox: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: portalTheme.colors.navyRaised, borderWidth: 1, borderColor: '#27466B', borderRadius: portalTheme.radius.md, paddingHorizontal: 10, marginTop: 16 },
  searchInput: { flex: 1, color: '#FFFFFF', fontSize: 13, outlineStyle: 'none' } as any,
  navList: { paddingVertical: 15, gap: 14 },
  navGroup: { gap: 4 },
  navGroupLabel: { color: '#8FA1BA', fontSize: 10, fontWeight: '900', paddingHorizontal: 10, marginBottom: 3 },
  navItem: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: portalTheme.radius.md, paddingHorizontal: 10 },
  navItemCollapsed: { justifyContent: 'center', paddingHorizontal: 0 },
  navItemActive: { backgroundColor: '#16385F' },
  navItemHover: { backgroundColor: '#173B63' },
  navText: { flex: 1, color: '#BEC9D8', fontSize: 13, fontWeight: '700' },
  navTextActive: { color: '#FFFFFF', fontWeight: '900' },
  collapseButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderTopWidth: 1, borderTopColor: '#27466B' },
  collapseText: { color: '#AEBBD0', fontSize: 12, fontWeight: '800' },
  main: { flex: 1, minWidth: 0 },
  header: { minHeight: 68, zIndex: portalTheme.zIndex.header, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, backgroundColor: portalTheme.colors.surface, borderBottomWidth: 1, borderBottomColor: portalTheme.colors.border, paddingHorizontal: 20 },
  headerLeft: { minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleCopy: { minWidth: 0, flex: 1 },
  breadcrumb: { color: portalTheme.colors.muted, fontSize: 10, fontWeight: '700' },
  headerTitle: { color: portalTheme.colors.text, fontSize: 18, fontWeight: '900', marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accountButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: portalTheme.radius.md, paddingHorizontal: 5 },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.navy },
  avatarText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  accountMenu: { position: 'absolute', top: 48, right: 0, width: 230, zIndex: portalTheme.zIndex.feedback, backgroundColor: portalTheme.colors.surface, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.md, padding: 12, shadowColor: '#061B35', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 7 } },
  accountName: { color: portalTheme.colors.text, fontSize: 13, fontWeight: '900' },
  accountMeta: { color: portalTheme.colors.muted, fontSize: 11, fontWeight: '700', marginTop: 3 },
  menuDivider: { height: 1, backgroundColor: portalTheme.colors.border, marginVertical: 10 },
  menuAction: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 },
  signOutText: { color: portalTheme.colors.danger, fontSize: 12, fontWeight: '900' },
  pageScroll: { flex: 1, minHeight: 0 },
  pageContent: { flex: 1, minHeight: 0, width: '100%', maxWidth: 1600, alignSelf: 'center', padding: 18 },
  moduleLoading: { minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 10 },
  moduleLoadingText: { color: portalTheme.colors.muted, fontSize: 13, fontWeight: '700' },
  stateScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: portalTheme.colors.canvas },
  stateIcon: { width: 58, height: 58, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coralSoft },
  stateTitle: { color: portalTheme.colors.text, fontSize: 24, fontWeight: '900', marginTop: 18, textAlign: 'center' },
  stateMessage: { color: portalTheme.colors.muted, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  stateButton: { minHeight: 44, justifyContent: 'center', backgroundColor: portalTheme.colors.navy, borderRadius: portalTheme.radius.md, paddingHorizontal: 18, marginTop: 20 },
  stateButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.82 },
});
