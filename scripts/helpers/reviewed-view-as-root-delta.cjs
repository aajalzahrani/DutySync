'use strict';
const a=require('node:assert/strict'),crypto=require('node:crypto'),ts=require('typescript');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
// The separately reviewed 2026-11-01 Preview Root R2 delta is inverted
// before the historical source pins are applied. This is test-only.
function undoReviewedPreviewRootR2(source){
 if(!source.includes('class ViewAsPreviewRenderBoundary'))return source;
 a.equal(sha(source),'D6504F276C29374A87482762A3B6F435EC8A1E26FB67E9C20B93FEEB40E3E1F6','Only exact reviewed View As Preview R2 root source can be normalized');
 const oldCoordinator="function ViewAsNavigationCoordinator() {\n  const session = useAppSession();\n  const previousKey = React.useRef(session.viewAsKey);\n\n  React.useLayoutEffect(() => {\n    const before = previousKey.current;\n    const after = session.viewAsKey;\n    previousKey.current = after;\n    if (session.isViewAsActive && ['blocked', 'signed_out'].includes(session.verificationStatus)) {\n      if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });\n      return;\n    }\n    if (before === after) return;\n    // Do not interfere with Login, Policy, forced updates, or Showcase transitions.\n    if (!before.startsWith('view-as:') && !after.startsWith('view-as:')) return;\n    if (!session.currentUser) {\n      if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });\n      return;\n    }\n    if (session.verificationStatus !== 'verified') return;\n    if (!navigationRef.isReady()) return;\n    // Invalidate the entire previous navigation history (including stack pages),\n    // not just the tabs, before showing the selected employee's Home.\n    navigationRef.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] });\n  }, [session.viewAsKey, session.currentUser, session.verificationStatus]);\n\n  return null;\n}";
 const newCoordinator="function ViewAsNavigationCoordinator() {\n  const session = useAppSession();\n  const previousKey = React.useRef(session.viewAsKey);\n\n  React.useLayoutEffect(() => {\n    const before = previousKey.current;\n    const after = session.viewAsKey;\n    if (session.isViewAsActive && ['blocked', 'signed_out'].includes(session.verificationStatus)) {\n      if (navigationRef.isReady()) {\n        navigationRef.resetRoot({ index: 0, routes: [{ name: 'Login' }] });\n        previousKey.current = after;\n      }\n      return;\n    }\n    if (before === after) return;\n    // Do not interfere with Login, Policy, forced updates, or Showcase transitions.\n    if (!before.startsWith('view-as:') && !after.startsWith('view-as:')) {\n      previousKey.current = after;\n      return;\n    }\n    if (!session.currentUser) {\n      if (navigationRef.isReady()) {\n        navigationRef.resetRoot({ index: 0, routes: [{ name: 'Login' }] });\n        previousKey.current = after;\n      }\n      return;\n    }\n    // Keep the transition pending until a verified session and the ROOT\n    // navigator are ready. A failed/early attempt must never be marked done.\n    if (session.verificationStatus !== 'verified' || !navigationRef.isReady()) return;\n    // A ref.reset() can target the currently focused nested tab; resetRoot()\n    // explicitly replaces the root Stack and mounts the chosen employee Home.\n    navigationRef.resetRoot({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] });\n    previousKey.current = after;\n  }, [session.viewAsKey, session.currentUser, session.verificationStatus]);\n\n  return null;\n}";
 const boundary="\n\n/** A render failure in a selected employee's Home must never leave the Owner\n * stranded on an empty screen. No identity, permissions, or production writes\n * are changed by this visual recovery surface. */\nclass ViewAsPreviewRenderBoundary extends React.Component<\n  { onExit: () => void; children: React.ReactNode }, { failed: boolean }\n> {\n  state = { failed: false };\n\n  static getDerivedStateFromError() { return { failed: true }; }\n\n  componentDidCatch(error: Error) {\n    // Deliberately log only the failure class: no name, identifier or stack.\n    console.warn('VIEW_AS_PREVIEW_RENDER_FAILED', error instanceof TypeError ? 'TYPE' : 'RENDER');\n  }\n\n  render() {\n    if (!this.state.failed) return this.props.children;\n    return (\n      <SafeAreaView style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: colors.cream }}>\n        <Text style={{ fontSize: 21, fontWeight: '800', color: colors.navy }}>Employee preview could not open</Text>\n        <Text style={{ marginTop: 12, fontSize: 14, lineHeight: 21, color: colors.mutedText }}>\n          The preview could not be displayed. No changes were made to the selected employee.\n        </Text>\n        <TouchableOpacity accessibilityRole=\"button\" accessibilityLabel=\"Exit unavailable View As preview\"\n          onPress={this.props.onExit}\n          style={{ marginTop: 22, backgroundColor: colors.navy, borderRadius: 14, alignItems: 'center', padding: 16 }}>\n          <Text style={{ fontSize: 15, fontWeight: '800', color: '#fff' }}>Exit View As</Text>\n        </TouchableOpacity>\n      </SafeAreaView>\n    );\n  }\n}\n\nfunction MainTabsPreviewGuard(props: any) {\n  const session = useAppSession();\n  if (!session.isViewAsActive) return <MainTabs {...props} />;\n  return (\n    <ViewAsPreviewRenderBoundary key={session.viewAsKey} onExit={session.exitViewAs}>\n      <MainTabs {...props} />\n    </ViewAsPreviewRenderBoundary>\n  );\n}\n";
 a.equal(source.split(newCoordinator).length,2,'Unique reviewed root coordinator');
 a.equal(source.split(boundary).length,2,'Unique reviewed preview recovery boundary');
 a.equal(source.split('component={MainTabsPreviewGuard}').length,2,'Unique reviewed Stack.Screen preview guard');
 const restored=source.replace(newCoordinator,oldCoordinator).replace(boundary,'').replace('component={MainTabsPreviewGuard}','component={MainTabs}');
 a.equal(sha(restored),'DA5E021680BBC8BBA1043654294B9C00E0E5EA74082583010FAFBD5E88526E24','Complete original root recovered with no other changes');
 return restored;
}
// Revert ONLY the complete, independently pinned R5.1 startup delta BEFORE
// checking the original immutable View As, appearance, and route baselines.
// This normalization is test-only: it never changes App.tsx or runtime behavior.
function undoReviewedR51Startup(source){
 if(!source.includes('InteractionManager.runAfterInteractions'))return source;
 a.equal(sha(source),'DA5E021680BBC8BBA1043654294B9C00E0E5EA74082583010FAFBD5E88526E24','Only reviewed R5.1 App source can be normalized');
 const changes=[
  ["import { ActivityIndicator, Image, InteractionManager, Linking, Platform, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';","import { ActivityIndicator, Image, Linking, Platform, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';"],
  ["    // R5.1: Owner-only historical alert cleanup must not contend with\n    // authenticated startup or the Home screen's first interactive frame.\n    const deferredCleanup = InteractionManager.runAfterInteractions(() => {\n      if (mounted) void cleanLegacySyncAlerts();\n    });\n\n    return () => {\n      mounted = false;\n      deferredCleanup.cancel();\n    };",
   "    void cleanLegacySyncAlerts();\n\n    return () => {\n      mounted = false;\n    };"],
 ];
 let restored=source;
 for(const [from,to] of changes){a.equal(restored.split(from).length,2,'Unique reviewed R5.1 startup fragment');restored=restored.replace(from,to);}
 a.equal(sha(restored),'4076119DCB9DFF3259C3F2B312BC08F3E7596D3B9D4999636E49CD9777DD1139','Restored complete R5 App must match reviewed source');
 return restored;
}
module.exports=function undoReviewedViewAsRoot(source){
 source=undoReviewedR51Startup(undoReviewedPreviewRootR2(source.replace(/\r\n/g,'\n')));
 if(!source.includes('ViewAsNavigationCoordinator'))return source;
 const ast=ts.createSourceFile('App.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const matches=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ViewAsNavigationCoordinator');a.equal(matches.length,1);
 const declaration=matches[0].getText(ast);
 a.equal(sha(declaration),'5F044D248981BC946578559169FBB696AA5D34BAEC5E8C27714BC0373A75FB7F','Only the behavior-tested View As coordinator is approved');
 const block='\n'+declaration+'\n\n',mount='      <ViewAsNavigationCoordinator />\n';
 a.equal(source.split(block).length,2);a.equal(source.split(mount).length,2);
 const restored=source.replace(block,'').replace(mount,'');
 a.equal(sha(restored),'7EAB066F0F328900E8A6FCB5F06548D372D53996CE6D1973E196861DE78BD103','Hero, native wiring, theme, routes and all non-View-As App bytes must equal the pre-edit source');
 return restored;
};
