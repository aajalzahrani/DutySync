import React, { Suspense, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { hasPortalCapability, resolvePortalAccess } from './portal/portalCapabilities';
import { PORTAL_MODULES, portalModuleByKey } from './portal/portalModuleRegistry';

function AccessState({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return (
    <View style={styles.stateScreen}>
      <View style={styles.stateIcon}><Ionicons name="shield-checkmark-outline" size={28} color={colors.navy} /></View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {action}
    </View>
  );
}

export default function OperationsPortalScreen({ navigation, route }: any) {
  const session = useAppSession();
  const { width } = useWindowDimensions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const access = useMemo(() => resolvePortalAccess(session.canonicalRole), [session.canonicalRole]);
  const authorizedModules = useMemo(
    () => PORTAL_MODULES.filter((module) => hasPortalCapability(access, module.capability)),
    [access],
  );
  const activeModule = portalModuleByKey(route?.params?.module || 'dashboard');
  const narrow = width < 760;

  if (session.verificationStatus === 'loading') {
    return <AccessState title="Verifying access" message="Checking your DutySync account." action={<ActivityIndicator color={colors.coral} style={{ marginTop: 18 }} />} />;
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

  const ModuleComponent = React.lazy(activeModule.lazyLoader);
  const filteredModules = authorizedModules.filter((module) => {
    const term = search.trim().toLowerCase();
    return !term || module.title.toLowerCase().includes(term) || module.searchKeywords.some((keyword) => keyword.includes(term));
  });
  const sidebarVisible = !narrow || drawerOpen;

  return (
    <View style={styles.root}>
      {sidebarVisible ? (
        <View style={[styles.sidebar, narrow && styles.sidebarOverlay]}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>DS</Text></View>
            <View><Text style={styles.brand}>DutySync</Text><Text style={styles.brandSub}>Operational Portal</Text></View>
            {narrow ? <Pressable accessibilityLabel="Close navigation" style={styles.iconButton} onPress={() => setDrawerOpen(false)}><Ionicons name="close" size={20} color={colors.text} /></Pressable> : null}
          </View>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color={colors.mutedText} />
            <TextInput accessibilityLabel="Search portal modules" value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor={colors.mutedText} style={styles.searchInput} />
          </View>
          <ScrollView contentContainerStyle={styles.navList}>
            {filteredModules.map((module) => {
              const selected = activeModule.key === module.key;
              return (
                <Pressable
                  key={module.key}
                  accessibilityRole="link"
                  accessibilityState={{ selected }}
                  style={[styles.navItem, selected && styles.navItemActive]}
                  onPress={() => {
                    navigation.navigate('OperationsPortal', { module: module.key });
                    setDrawerOpen(false);
                  }}
                >
                  <Ionicons name={module.icon as any} size={19} color={selected ? colors.coral : colors.mutedText} />
                  <Text style={[styles.navText, selected && styles.navTextActive]}>{module.title}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={styles.scopeCard}>
            <Text style={styles.scopeLabel}>SIGNED IN AS</Text>
            <Text numberOfLines={1} style={styles.scopeName}>{session.currentUser?.fullName || session.currentUser?.employeeName || 'DutySync user'}</Text>
            <Text style={styles.scopeRole}>{access.role.replace('_', ' ')}</Text>
          </View>
        </View>
      ) : null}
      <View style={styles.main}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {narrow ? <Pressable accessibilityLabel="Open navigation" style={styles.iconButton} onPress={() => setDrawerOpen(true)}><Ionicons name="menu" size={22} color={colors.text} /></Pressable> : null}
            <View>
              <Text style={styles.breadcrumb}>Operational Portal / {activeModule.title}</Text>
              <Text style={styles.headerTitle}>{activeModule.title}</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" style={styles.signOutButton} onPress={() => void session.signOutSafely()}>
            <Ionicons name="log-out-outline" size={18} color={colors.text} />
            {!narrow ? <Text style={styles.signOutText}>Sign Out</Text> : null}
          </Pressable>
        </View>
        <View style={styles.pageScroll}>
          <View style={styles.pageContent}>
          <Suspense fallback={<View style={styles.moduleLoading}><ActivityIndicator color={colors.coral} /><Text style={styles.moduleLoadingText}>Loading module</Text></View>}>
            <ModuleComponent module={activeModule} navigation={navigation} session={session} />
          </Suspense>
          </View>
        </View>
      </View>
      {narrow && drawerOpen ? <Pressable accessibilityLabel="Close navigation" style={styles.backdrop} onPress={() => setDrawerOpen(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: colors.cream },
  sidebar: { width: 264, backgroundColor: '#FFFFFF', borderRightWidth: 1, borderRightColor: colors.lightBorder, padding: 18, zIndex: 3 },
  sidebarOverlay: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 286, shadowColor: '#061B35', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 8, height: 0 } },
  backdrop: { ...StyleSheet.absoluteFillObject, zIndex: 2, backgroundColor: 'rgba(6,27,53,0.28)' },
  brandRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 11 },
  brandMark: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  brandMarkText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  brand: { color: colors.text, fontSize: 18, fontWeight: '900' },
  brandSub: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 1 },
  searchBox: { height: 42, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 7, paddingHorizontal: 11, marginTop: 18 },
  searchInput: { flex: 1, color: colors.text, fontSize: 13, outlineStyle: 'none' } as any,
  navList: { gap: 4, paddingVertical: 16 },
  navItem: { minHeight: 43, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 7, paddingHorizontal: 11 },
  navItemActive: { backgroundColor: colors.coralSoft },
  navText: { flex: 1, color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  navTextActive: { color: colors.text },
  scopeCard: { borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 14 },
  scopeLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900' },
  scopeName: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 5 },
  scopeRole: { color: colors.coral, fontSize: 11, fontWeight: '800', textTransform: 'capitalize', marginTop: 2 },
  main: { flex: 1, minWidth: 0 },
  header: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: colors.lightBorder, paddingHorizontal: 24 },
  headerLeft: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  breadcrumb: { color: colors.mutedText, fontSize: 10, fontWeight: '700' },
  headerTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 2 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 7, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', marginLeft: 'auto' },
  signOutButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 7, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12 },
  signOutText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  pageScroll: { flex: 1, minHeight: 0 },
  pageContent: { flex: 1, minHeight: 0, width: '100%', maxWidth: 1440, alignSelf: 'center', padding: 18 },
  moduleLoading: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 10 },
  moduleLoadingText: { color: colors.mutedText, fontSize: 13, fontWeight: '700' },
  stateScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.cream },
  stateIcon: { width: 62, height: 62, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  stateTitle: { color: colors.text, fontSize: 26, fontWeight: '900', marginTop: 18, textAlign: 'center' },
  stateMessage: { color: colors.mutedText, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  stateButton: { minHeight: 46, justifyContent: 'center', backgroundColor: colors.navy, borderRadius: 8, paddingHorizontal: 18, marginTop: 20 },
  stateButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
});
