import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as SystemUI from 'expo-system-ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { createScopedAppearancePreferences } from './scopedAppearancePreferences';
import {
  PREMIUM_APPEARANCE_ENABLED,
  premiumAppearancePalette, resolvePremiumAppearance, resolveManualPremiumAppearance,
  type PremiumAppearanceMode, type PremiumAppearancePalette,
} from './premiumAppearancePolicy';

type Context = {
  mode: PremiumAppearanceMode;
  resolved: 'light' | 'dark';
  hydrated:boolean;
  palette: typeof premiumAppearancePalette.light | typeof premiumAppearancePalette.dark;
  setMode: (mode: PremiumAppearanceMode) => Promise<void>;
};
const light: Context = Object.freeze({
  mode:'light' as const,resolved:'light' as const,palette:premiumAppearancePalette.light,hydrated:true,
  setMode:async () => undefined,
});
const AppearanceContext = createContext<Context>(light);
export function PremiumAppearanceProvider({children}:{children:React.ReactNode}) {
  const [preference,setPreference] = useState<{mode:PremiumAppearanceMode;hydrated:boolean}>({mode:'light',hydrated:false});
  const {mode,hydrated}=preference;
  const firstHydrationComplete=useRef(false);
  const preferences = useMemo(() => createScopedAppearancePreferences({
    read: key => AsyncStorage.getItem(key),
    write: (key,next) => AsyncStorage.setItem(key,next),
    publish: setPreference,
  }), []);
  useEffect(() => {
    if (!PREMIUM_APPEARANCE_ENABLED) return undefined;
    const unsubscribe=onAuthStateChanged(auth,user=>{void preferences.selectAccount(user?.uid||null);});
    return () => {unsubscribe();preferences.deactivate();};
  }, [preferences]);
  const setMode = useCallback(async (next: PremiumAppearanceMode) => {
    if (!PREMIUM_APPEARANCE_ENABLED) return;
    if (next !== 'light' && next !== 'dark') throw new Error('Unsupported appearance mode');
    await preferences.setMode(next);
  }, [preferences]);
  const resolved=resolveManualPremiumAppearance(mode);
  useEffect(()=>{
    if (!PREMIUM_APPEARANCE_ENABLED) return;
    void SystemUI.setBackgroundColorAsync(premiumAppearancePalette[resolved].background).catch(()=>undefined);
  },[resolved]);
  const context=useMemo<Context>(()=>({mode:resolved,resolved,hydrated,palette:premiumAppearancePalette[resolved],setMode}),
    [mode,resolved,hydrated,setMode]);
  // Avoid mounting the initial themed tree before its scoped preference is
  // loaded. Never remount navigation/session providers on later UID changes.
  if(PREMIUM_APPEARANCE_ENABLED&&!hydrated&&!firstHydrationComplete.current)return null;
  if(hydrated)firstHydrationComplete.current=true;
  return <AppearanceContext.Provider value={PREMIUM_APPEARANCE_ENABLED ? context : light}>{children}</AppearanceContext.Provider>;
}
export function usePremiumAppearance() {return useContext(AppearanceContext);}
/** Isolated fixture boundary only. Never registered in app navigation. Metro
 * production builds cannot enable it, even if a caller accidentally renders it.
 * Does not read/write storage, subscribe to Auth or change system UI. */
export function PremiumAppearanceTestBoundary({children,mode,system='light'}:{
  children:React.ReactNode;mode:PremiumAppearanceMode;system?:'light'|'dark';
}) {
  const resolved=resolvePremiumAppearance(mode,system);
  const value=useMemo<Context>(()=>({mode,resolved,palette:premiumAppearancePalette[resolved],hydrated:true,setMode:async()=>undefined}),[mode,resolved]);
  if(typeof __DEV__==='undefined'||!__DEV__)return <>{children}</>;
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
export function usePremiumStyles<T>(factory: (palette: PremiumAppearancePalette) => T): T {
  const { palette } = usePremiumAppearance();
  return useMemo(() => factory(palette), [factory,palette]);
}
