import * as Application from 'expo-application';
import React from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { useLoginController } from './auth/useLoginController';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { adaptLoginAppearance } from './appearance/premiumEntryAppearance';

export default function LoginScreen({ navigation }: any) {
  const {palette,resolved}=usePremiumAppearance();
  const styles=React.useMemo(()=>adaptLoginAppearance(baseStyles,palette,resolved),[palette,resolved]);
  const { email, setEmail, password, setPassword, loading, handleLogin, handleDemo } = useLoginController(navigation);

  const loginAppVersionText = `${Application.nativeApplicationVersion || '1.0.0'} (${Application.nativeBuildVersion || '1'})`;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.logoWrap}>
            <LinearGradient colors={[colors.navy, colors.navySoft]} style={styles.logo}>
              <Text style={styles.logoText}>DS</Text>
            </LinearGradient>
            <Text style={styles.appName}>DutySync</Text>
            <Text style={styles.tagline}>Schedule, requests, and bookings.</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign In</Text>
            <Text style={styles.cardSub}>Use the username or work email</Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="Username or Work Email" placeholderTextColor={palette.secondary} style={styles.input} autoCapitalize="none" keyboardType="email-address" returnKeyType="next" />
            <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={palette.secondary} style={styles.input} secureTextEntry returnKeyType="done" onSubmitEditing={handleLogin} />
            <TouchableOpacity style={styles.button} onPress={handleLogin} disabled={loading} activeOpacity={0.88}>
              {loading ? <ActivityIndicator color={palette.onCoralAction} /> : <Text style={styles.buttonText}>Sign In</Text>}
            </TouchableOpacity>

            <View style={styles.helpColumn}>
              <TouchableOpacity style={styles.demoBtn} onPress={handleDemo}>
                <Ionicons name="sparkles-outline" size={17} color={resolved==='dark'?palette.text:colors.navy} />
                <Text style={styles.demoText}>Explore Demo</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('RequestAccess')}>
                <Ionicons name="person-add-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>Request Access</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ResetPassword', { email })}>
                <Ionicons name="help-circle-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>Forgot password?</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ActivateAccount')}>
                <Ionicons name="person-add-outline" size={17} color={colors.coral} />
                <Text style={styles.helpText}>First time login?</Text>
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.footer}>v{loginAppVersionText}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 28, paddingBottom: 32, justifyContent: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 24 },
  logo: { width: 92, height: 92, borderRadius: 32, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  logoText: { color: '#fff', fontSize: 30, fontWeight: '900' },
  appName: { color: colors.text, fontSize: 36, fontWeight: '900', letterSpacing: -1, marginTop: 14 },
  tagline: { color: colors.mutedText, fontSize: 14, fontWeight: '700', textAlign: 'center', lineHeight: 20, marginTop: 6, maxWidth: 310 },
  card: { backgroundColor: 'rgba(255,255,255,0.96)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 28, padding: 20, ...shadow.soft },
  cardTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 5, marginBottom: 16 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 12 },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
  helpColumn: { gap: 10, marginTop: 14 },
  demoBtn: { minHeight: 44, borderRadius: 16, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  demoText: { color: colors.navy, fontWeight: '900', fontSize: 13, textAlign: 'center' },
  helpBtn: { minHeight: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8 },
  helpText: { color: colors.coral, fontWeight: '900', fontSize: 13, textAlign: 'center' },
  infoCard: { marginTop: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 22, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center', ...shadow.soft },
  infoTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  infoSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 3, lineHeight: 17 },
  footer: { textAlign: 'center', color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 20 },
});
