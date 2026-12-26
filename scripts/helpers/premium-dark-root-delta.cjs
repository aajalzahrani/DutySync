'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const BEFORE='056766B84DCB525B0BD1A0C0AE6A4B7A88D1F8EF282C96C4988BC33C2D1FABF4';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
// Only the enumerated appearance delta may be undone. The restored complete
// source must equal the independently supplied 13:02 source, not a new baseline.
module.exports=function undoReviewedPremiumDarkRoot(source){
 source=require('./reviewed-view-as-root-delta.cjs')(source);
 if(!source.includes("'./app/appearance/premiumRootAppearance'"))return source;
 let next=source;
 const replace=(from,to,count=1)=>{assert.equal(next.split(from).length-1,count,'Exact reviewed Dark root binding: '+from);next=next.split(from).join(to);};
 replace("import { PremiumAppearanceProvider, usePremiumAppearance } from './app/appearance/PremiumAppearanceContext';","import { PremiumAppearanceProvider } from './app/appearance/PremiumAppearanceContext';");
 replace("import { useScreenAppearance } from './app/appearance/premiumScreenAppearance';\n",'');
 replace("import { forceUpdateSlots, onboardingSlots, tabBadgeSlots } from './app/appearance/premiumRootAppearance';\n",'');
 replace('  const {palette,resolved}=usePremiumAppearance();\n','',2);
 replace('  const badge=useScreenAppearance(baseBadge,tabBadgeSlots);\n','');
 replace('  const onboarding=useScreenAppearance(baseOnboarding,onboardingSlots);\n','',2);
 replace('  const forceUpdate=useScreenAppearance(baseForceUpdate,forceUpdateSlots);\n','');
 replace("resolved==='dark'?palette.surface:'rgba(255,255,255,0.97)'","'rgba(255,255,255,0.97)'");
 replace("resolved==='dark'?palette.controlBorder:colors.lightBorder || colors.border",'colors.lightBorder || colors.border');
 replace("resolved==='dark'?palette.accent:colors.coral || colors.accent",'colors.coral || colors.accent');
 replace("resolved==='dark'?palette.secondary:colors.mutedText || colors.subtle",'colors.mutedText || colors.subtle');
 replace("resolved==='dark'?palette.background:colors.cream",'colors.cream',2);
 replace('const baseForceUpdate = {','const forceUpdate = {');
 replace('const baseBadge = {','const badge = {');
 replace('const baseOnboarding = {','const onboarding = {');
 replace('      <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />\n','');
 replace('    <AppSessionProvider initialUser={initialUser} initialStatus={initialSessionStatus}>','    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />\n    <AppSessionProvider initialUser={initialUser} initialStatus={initialSessionStatus}>');
 replace('    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />','    <PremiumAppearanceProvider>\n    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />');
 replace('    </AppSessionProvider>\n    </SafeAreaProvider>','    </AppSessionProvider>\n    </PremiumAppearanceProvider>\n    </SafeAreaProvider>');
 replace('    <UpdateManagerProvider>\n      <PremiumAppearanceProvider>\n      <DutySyncApp />\n      </PremiumAppearanceProvider>\n    </UpdateManagerProvider>','    <UpdateManagerProvider>\n      <DutySyncApp />\n    </UpdateManagerProvider>');
 assert.equal(digest(next),BEFORE,'Non-theme App drift: full restoration must equal the immutable 13:02 evidence');
 return next;
};
