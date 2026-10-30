'use strict';
const a=require('node:assert/strict'),crypto=require('node:crypto'),ts=require('typescript');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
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
 source=undoReviewedR51Startup(source.replace(/\r\n/g,'\n'));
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
