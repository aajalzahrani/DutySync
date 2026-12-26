'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
// Preserved full App before this round, independently matched to its snapshot.
const BEFORE='B2C26C944D6193B69991D124C9F80BBE6D987C6AA8450974704B53E1836AF401';
module.exports=function withoutReviewedAppearanceChrome(source){
 source=require('./premium-dark-root-delta.cjs')(source);
 if(digest(source)===BEFORE)return source;
 const changes=[
  ["import { createNavigationContainerRef } from '@react-navigation/native';","import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';"],
  ["import { PremiumNavigationContainer as NavigationContainer, PremiumStatusBar as StatusBar } from './app/appearance/PremiumNavigationAppearance';","import { StatusBar } from 'expo-status-bar';"],
  ['    <PremiumAppearanceProvider>\n    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />','    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />\n    <PremiumAppearanceProvider>'],
 ];
 let restored=source;for(const [from,to]of changes){assert.equal(restored.split(from).length-1,1,'Exactly one reviewed appearance binding');restored=restored.replace(from,to);}
 assert.equal(digest(restored),BEFORE,'Unreviewed App change outside appearance chrome');return restored;
};
