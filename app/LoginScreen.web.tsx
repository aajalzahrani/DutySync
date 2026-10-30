import * as Application from 'expo-application';
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from './icons/DutySyncIonicons';
import SemanticTextInput from './components/SemanticTextInput';

import { useLoginController } from './auth/useLoginController';
import { portalTheme, usePortalStyles, type PortalTheme } from './portal/ui/portalTheme';

export default function LoginScreen({ navigation }: any) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  const { width } = useWindowDimensions();
  const compact = width < 860;
  const narrow = width < 600;
  const { email, setEmail, password, setPassword, loading, passwordVisible, setPasswordVisible, handleLogin, handleDemo } = useLoginController(navigation);
  const version = `${Application.nativeApplicationVersion || '1.0.0'} (${Application.nativeBuildVersion || '1'})`;

  return (
    <View style={[styles.screen, narrow && styles.screenNarrow]}>
      <View style={[styles.shell, compact && styles.shellCompact]}>
        {!compact ? (
          <View style={styles.identityPanel}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>DS</Text></View>
            <Text style={styles.brandName}>DutySync</Text>
            <Text style={styles.brandTitle}>Operational work, clearly organized.</Text>
            <Text style={styles.brandBody}>Coverage, requests, bookings, schedules, and service operations in one secure workspace.</Text>
            <View style={styles.signalList}>
              <Signal icon="shield-checkmark-outline" label="Verified employee access" />
              <Signal icon="grid-outline" label="Role-aware operational modules" />
              <Signal icon="phone-portrait-outline" label="One account across web and mobile" />
            </View>
          </View>
        ) : null}

        <ScrollView style={styles.formPane} contentContainerStyle={[styles.formScroll, narrow && styles.formScrollNarrow]} keyboardShouldPersistTaps="handled">
          <View style={styles.formWrap}>
            {compact ? <View style={styles.compactBrand}><View style={styles.compactMark}><Text style={styles.compactMarkText}>DS</Text></View><Text style={styles.compactBrandText}>DutySync</Text></View> : null}
            <Text style={styles.title}>Sign in</Text>
            <Text style={styles.subtitle}>Use your username or work email.</Text>

            <View style={styles.form}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Username or Work Email</Text>
                <SemanticTextInput
                  {...({ autoComplete: 'username', inputMode: 'text' } as any)}
                  semanticType="text"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="name@kfmc.med.sa"
                  placeholderTextColor={portalTheme.colors.muted}
                  autoCapitalize="none"
                  style={styles.input}
                  returnKeyType="next"
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordField}>
                  <SemanticTextInput
                    {...({ autoComplete: 'current-password' } as any)}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Enter password"
                    placeholderTextColor={portalTheme.colors.muted}
                    secureTextEntry={!passwordVisible}
                    style={styles.passwordInput}
                    returnKeyType="done"
                    onSubmitEditing={() => void handleLogin()}
                  />
                  <Pressable accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'} onPress={() => setPasswordVisible(!passwordVisible)} style={styles.visibilityButton}>
                    <Ionicons name={passwordVisible ? 'eye-off-outline' : 'eye-outline'} size={19} color={portalTheme.colors.muted} />
                  </Pressable>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: loading, busy: loading }}
                disabled={loading}
                onPress={() => void handleLogin()}
                style={({ hovered, focused, pressed }: any) => [styles.submit, hovered && styles.submitHover, focused && styles.focused, pressed && styles.pressed, loading && styles.disabled]}
              >
                {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.submitText}>Sign In</Text>}
              </Pressable>
            </View>

            <View style={styles.links}>
              <TextLink label="Forgot password?" onPress={() => navigation.navigate('ResetPassword', { email })} />
              <TextLink label="First time login?" onPress={() => navigation.navigate('ActivateAccount')} />
              <TextLink label="Request access" onPress={() => navigation.navigate('RequestAccess')} />
            </View>
            <Pressable accessibilityRole="button" onPress={() => void handleDemo()} style={styles.demoButton}>
              <Ionicons name="sparkles-outline" size={16} color={portalTheme.colors.iconPrimary} />
              <Text style={styles.demoText}>Explore Demo</Text>
            </Pressable>
            <Text style={styles.version}>Version {version}</Text>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function Signal({ icon, label }: { icon: string; label: string }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <View style={styles.signal}><View style={styles.signalIcon}><Ionicons name={icon as any} size={17} color={portalTheme.colors.coral} /></View><Text style={styles.signalText}>{label}</Text></View>;
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  const {portalTheme,styles} = usePortalStyles(createPortalStyles);
  return <Pressable accessibilityRole="link" onPress={onPress} style={({ focused }: any) => [styles.textLink, focused && styles.focused]}><Text style={styles.textLinkText}>{label}</Text></Pressable>;
}

const createPortalStyles = (portalTheme:PortalTheme) => StyleSheet.create({
  screen: { flex: 1, minHeight: '100vh' as any, backgroundColor: portalTheme.colors.canvas, padding: 24 },
  screenNarrow: { padding: 12 },
  shell: { flex: 1, width: '100%', maxWidth: 1180, minHeight: 650, alignSelf: 'center', flexDirection: 'row', overflow: 'hidden', backgroundColor: portalTheme.colors.surface, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.lg, shadowColor: '#061B35', shadowOpacity: 0.12, shadowRadius: 28, shadowOffset: { width: 0, height: 14 } },
  shellCompact: { maxWidth: 560, minHeight: 0, flexDirection: 'column' },
  identityPanel: { width: '48%', justifyContent: 'center', backgroundColor: portalTheme.colors.navy, padding: 52 },
  brandMark: { width: 52, height: 52, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coral },
  brandMarkText: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  brandName: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', marginTop: 18 },
  brandTitle: { color: '#FFFFFF', fontSize: 30, lineHeight: 37, fontWeight: '900', marginTop: 44, maxWidth: 420 },
  brandBody: { color: '#B7C4D5', fontSize: 14, lineHeight: 22, fontWeight: '600', marginTop: 14, maxWidth: 420 },
  signalList: { gap: 12, marginTop: 34 },
  signal: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  signalIcon: { width: 34, height: 34, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.navyRaised },
  signalText: { color: '#D7DFEA', fontSize: 13, fontWeight: '700' },
  formPane: { flex: 1, minWidth: 0 },
  formScroll: { flexGrow: 1, justifyContent: 'center', padding: 42 },
  formScrollNarrow: { padding: 22 },
  formWrap: { width: '100%', maxWidth: 420, alignSelf: 'center' },
  compactBrand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 28 },
  compactMark: { width: 38, height: 38, borderRadius: portalTheme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: portalTheme.colors.coral },
  compactMarkText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  compactBrandText: { color: portalTheme.colors.iconPrimary, fontSize: 18, fontWeight: '900' },
  title: { color: portalTheme.colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: portalTheme.colors.muted, fontSize: 14, lineHeight: 20, marginTop: 7 },
  form: { gap: 16, marginTop: 28 },
  fieldGroup: { gap: 7 },
  label: { color: portalTheme.colors.text, fontSize: 12, fontWeight: '800' },
  input: { height: 44, borderWidth: 1, borderColor: portalTheme.colors.borderStrong, borderRadius: portalTheme.radius.md, backgroundColor: portalTheme.colors.surface, color: portalTheme.colors.text, fontSize: 14, paddingHorizontal: 12, outlineStyle: 'none' } as any,
  passwordField: { height: 44, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: portalTheme.colors.borderStrong, borderRadius: portalTheme.radius.md, backgroundColor: portalTheme.colors.surface },
  passwordInput: { flex: 1, height: 42, color: portalTheme.colors.text, fontSize: 14, paddingHorizontal: 12, outlineStyle: 'none' } as any,
  visibilityButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  submit: { height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: portalTheme.radius.md, backgroundColor: portalTheme.colors.navy, marginTop: 4 },
  submitHover: { backgroundColor: portalTheme.colors.navyRaised },
  submitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 20 },
  textLink: { paddingVertical: 3 },
  textLinkText: { color: portalTheme.colors.coralText, fontSize: 12, fontWeight: '800' },
  demoButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: portalTheme.colors.border, borderRadius: portalTheme.radius.md, marginTop: 22 },
  demoText: { color: portalTheme.colors.iconPrimary, fontSize: 12, fontWeight: '900' },
  version: { color: portalTheme.colors.muted, fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 18 },
  focused: { outlineStyle: 'solid', outlineColor: portalTheme.colors.focus, outlineWidth: 2, outlineOffset: 2 } as any,
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.56 },
});
const styles = createPortalStyles(portalTheme);
