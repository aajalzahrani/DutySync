'use strict';
const ts=require('typescript');
const assert=require('node:assert/strict');
const {undoContrast,correctionPaths}=require('./premium-dark-contrast-delta.cjs');
const semanticTokens=new Set(['background','surface','elevated','text','secondary','border','hero','accent','accentSoft','success','warning','divider','control','controlBorder','placeholder','focus','danger','dangerSoft','successSoft','warningSoft','info','infoSoft','selection','selectedText','disabledSurface','disabledText','action','onAction','overlay','dangerAction','successAction','onFilledAction','coralAction','onCoralAction','errorText','fieldBorder','violet','violetSoft']);
function pureCondition(n){
 if(ts.isIdentifier(n)||ts.isStringLiteral(n)||ts.isNumericLiteral(n)||[ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword].includes(n.kind))return true;
 if(ts.isPropertyAccessExpression(n))return pureCondition(n.expression);
 if(ts.isParenthesizedExpression(n))return pureCondition(n.expression);
 if(ts.isBinaryExpression(n)&&[ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken,ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind))return pureCondition(n.left)&&pureCondition(n.right);
 return false;
}
function safeToken(n){return ts.isStringLiteral(n)?semanticTokens.has(n.text):ts.isConditionalExpression(n)&&pureCondition(n.condition)&&safeToken(n.whenTrue)&&safeToken(n.whenFalse);}
const inputPaths=new Set(require('./premium-dark-input-paths.json'));
const paths=new Map([
 ['app/StaffPersonnelFileLookupScreen.tsx','s'],['app/educationalActivities/EducationalManagementUI.tsx','managementStyles'],
 ['app/PersonnelFileScreen.tsx','s'],['app/ProfileGroupDetailScreen.tsx','s'],['app/educatorHub/TraineeEventsWorkspace.tsx','s'],
 ['app/OperationsPortalScreen.tsx','p'],['app/appControl/AppControlScreen.tsx','styles'],['app/EmployeeManagementScreen.tsx','s'],['app/EducatorHubScreen.tsx','s'],['app/educatorHub/EducationTrainerWorkspace.tsx','s'],
 ['app/dashboard/OperationsDashboardExperience.tsx','styles'],['app/OfficialScheduleExportModal.tsx','styles'],
 ['app/RequestSettingsScreen.tsx','s'],['app/OrienteeDirectoryScreen.tsx','s'],
 ['app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx','s'],['app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx','styles'],['app/EducatorEvaluationDetailsScreen.tsx','s'],
 ['app/TraineeAttendanceQrScannerScreen.tsx','styles'],['app/TraineeAttendanceScreen.tsx','styles'],['app/TraineeAttendanceControlPanelScreen.tsx','styles'],
 ['app/RespiratoryEquipmentScreen.tsx','s'],['app/RespiratoryEquipmentAdminScreen.tsx','s'],['app/components/RosterImport.tsx','s'],
 ['app/SwapApprovalsScreen.tsx','s'],['app/SwapInboxScreen.tsx','s'],['app/SwapRequestScreen.tsx','s'],
 ['app/excellence/RcaChallengeBuilder.tsx','s'],['app/excellence/RcaChallengeExperience.tsx','s'],['app/excellence/RcaChallengeManagement.tsx','s'],
 ['app/excellence/ExcellenceScreen.tsx','s'],
 ['app/operationsPulse/PlanCapacityManager.tsx','s'],['app/TraineeAttendanceQrDisplayScreen.tsx','styles'],['app/educatorHub/TraineeEventBadge.tsx','s'],
 ['app/BookingsScreen.tsx','s'],['app/EventsScreen.tsx','s'],['app/RequestsScreen.tsx','s'],
 ['app/OperationsDashboardScreen.tsx','s'],['app/operationsPulse/OperationsPulseContent.tsx','s'],['app/components/EmployeeSearchPicker.tsx','s'],
 ['app/CalendarScreen.tsx','s'],['app/NewRequestScreen.tsx','s'],['app/RequestDetailsScreen.tsx','styles'],
 ['app/TimeBalanceScreen.tsx','s'],
 ['app/HelpfulToolsScreen.tsx','s'],['app/IdealSettingsScreen.tsx','s'],
 ['app/technicalSupport/TechnicalSupportPanel.tsx','s'],
 ['app/StaffScheduleLookupScreen.tsx','s'],['app/AccessRequestsScreen.tsx','s'],
 ['app/HomeScreen.tsx','s'],['app/LoadStatsScreen.tsx','s'],['app/AlertsScreen.tsx','s'],['app/ProfileScreen.tsx','s'],
 ['app/EducatorTraineeProfileScreen.tsx','s'],['app/EducatorSpotCheckScreen.tsx','s'],
 ['app/educatorHub/SummativePreceptorPicker.tsx','s'],['app/EducatorSummativeScreen.tsx','s'],['app/educatorHub/EducationQualityReportsWorkspace.tsx','s'],
 ['app/educatorHub/MySpotCheckDetailsView.tsx','s'],['app/educatorHub/TraineeReviewDetailsView.tsx','s'],['app/EducatorSpotCheckDetailsScreen.tsx','s'],
 ['app/EducatorEvaluationCenterScreen.tsx','s'],['app/EducatorTrainingDashboardScreen.tsx','s'],
 ['app/MyEvaluationsScreen.tsx','s'],['app/MyEvaluationDetailsScreen.tsx','s'],
 ['app/educatorHub/TraineeReviewsWorkspace.tsx','s'],['app/educatorHub/EducatorHubEducationWorkspace.tsx','s'],
 ['app/ActivateAccountScreen.tsx','s'],['app/OwnerPasswordResetScreen.tsx','s'],['app/ResetPasswordScreen.tsx','s'],
 ['app/RequestAccessScreen.tsx','s'],['app/StaffDirectoryScreen.tsx','s'],
 ['app/components/EquipmentPlateScannerModal.tsx','s'],['app/events/components/EventsPeriodSelector.tsx','styles'],
 ['app/events/components/IosEventDetailsScreen.tsx','styles'],['app/events/components/EventDetailsDiagnosticsPanel.tsx','styles'],
 ['app/ForceChangePasswordScreen.tsx','s'],['app/PrivacyPolicyScreen.tsx','s'],['app/MobileSchedulingUnavailableScreen.tsx','s'],
 ['app/components/SemanticDateTimePicker.web.tsx','styles'],
 ['app/dailyClinicalProgress/DailyClinicalProgressTimeline.tsx','s'],['app/timeBalance/TimeBalanceEntryCard.tsx','s'],
 ['app/showcase/ExecutiveShowcaseControlScreen.tsx','s'],['app/SwapRejectionReasonPanel.tsx','s'],
 ['app/notifications/NotificationHealthPanel.tsx','s'],['app/security/BiometricLockContext.tsx','s'],
 ['app/appControl/AppControlRuntimeProvider.tsx','styles'],['app/showcase/ExecutiveShowcaseUnavailableScreen.tsx','s'],
 ['app/portal/modules/PortalOperationalModule.tsx','styles'],['app/appControl/InternalAnnouncementBanner.tsx','styles'],
 ['app/components/OperationalPremiumVisuals.tsx','s'],
 ['app/EducationalActivityDetailsScreen.tsx','s'],['app/EducationalActivitiesScreen.tsx','s'],
 ['app/EducationalActivityEditorScreen.tsx','s'],['app/EducationalActivityManagementDetailsScreen.tsx','operationalStyles'],
 ['app/educationalActivities/EducationalActivityPolicyEditor.tsx','s'],['app/EducationalActivityQrScannerScreen.tsx','styles'],
 ['app/EducationalActivityQrDisplayScreen.tsx','s'],['app/educationalActivities/EducationalPeoplePicker.tsx','s'],
 ['app/EducationalActivityManagementScreen.tsx','localStyles'],
 ['app/educationalActivities/EducationalActivitiesUI.tsx','styles'],
 ['app/dailyClinicalProgress/DailyClinicalIdentityStrip.tsx','s'],['app/educatorHub/SummativeUI.tsx','s'],['app/educatorHub/EducatorHubUI.tsx','s'],
 ['app/events/components/EventsFilterModal.tsx','styles'],['app/events/components/EventDetailsModal.tsx','styles'],
 ['app/viewAs/ViewAsSheet.tsx','s'],['app/components/DutySyncModalAlert.tsx','styles'],
 ['app/events/components/EventCard.tsx','styles'],['app/events/components/EventDetailExperience.tsx','styles'],
 ['app/dashboard/supervisors/OnDutySupervisorsCard.tsx','styles'],['app/DutySyncAdBanner.native.tsx','s'],
 ['app/DutySyncAdBanner.tsx','s'],['app/portal/PortalNotFoundScreen.tsx','styles'],
]);
function undo(source,file){
 source=undoContrast(source,file);
 if(!paths.has(file)&&!inputPaths.has(file)&&!correctionPaths.has(file))return source;
 source=source.replace(/\r\n/g,'\n');
 const tree=ts.createSourceFile(file,source,99,true,ts.ScriptKind.TSX),printer=ts.createPrinter({removeComments:true});
 const transform=ts.transform(tree,[ctx=>{
  const f=ctx.factory;function visit(n){
   if(file==='app/components/RosterImport.tsx'&&ts.isFunctionDeclaration(n)&&n.name?.text==='getTimelineBadgeStyle'&&n.parameters.length!==1){
    assert.equal(n.parameters.length,2);assert.equal(n.parameters[1].getText(tree),'s: typeof baseReviewedStyles');
    n=f.updateFunctionDeclaration(n,n.modifiers,n.asteriskToken,n.name,n.typeParameters,n.parameters.slice(0,1),n.type,n.body);
   }
   if(file==='app/components/RosterImport.tsx'&&ts.isCallExpression(n)&&n.expression.getText(tree)==='getTimelineBadgeStyle'&&n.arguments.length!==1){
    assert.equal(n.arguments.length,2);assert.equal(n.arguments[1].getText(tree),'s');n=f.updateCallExpression(n,n.expression,n.typeArguments,[n.arguments[0]]);
   }
   if(file==='app/CalendarScreen.tsx'&&ts.isPropertyAccessExpression(n)&&n.expression.getText(tree)==='baseReviewedStyles'&&['shiftDotWork','shiftDotOff','shiftDotLeave','shiftDotNone'].includes(n.name.text))return f.updatePropertyAccessExpression(n,f.createIdentifier('s'),n.name);
   if(inputPaths.has(file)&&ts.isImportDeclaration(n)){
    if(/\/AppearanceTextInput$/.test(n.moduleSpecifier.text))return undefined;
    if(n.moduleSpecifier.text==='react-native'&&n.importClause?.namedBindings&&ts.isNamedImports(n.importClause.namedBindings)){
     const clause=n.importClause;n=f.updateImportDeclaration(n,n.modifiers,f.updateImportClause(clause,clause.isTypeOnly,clause.name,f.updateNamedImports(clause.namedBindings,clause.namedBindings.elements.filter(e=>e.name.text!=='TextInput'||e.propertyName))),n.moduleSpecifier,n.attributes);
    }
   }
   if(file==='app/components/SemanticDateTimePicker.web.tsx'){
    if(ts.isImportDeclaration(n)&&/\/premiumCalendarAppearance$/.test(n.moduleSpecifier.text)&&n.importClause?.namedBindings&&ts.isNamedImports(n.importClause.namedBindings)){
     const clause=n.importClause;n=f.updateImportDeclaration(n,n.modifiers,f.updateImportClause(clause,clause.isTypeOnly,clause.name,f.updateNamedImports(clause.namedBindings,clause.namedBindings.elements.filter(e=>e.name.text!=='premiumWebPickerOverrides'))),n.moduleSpecifier,n.attributes);
    }
    if(ts.isSpreadAssignment(n)&&n.expression.getText(tree)==='premiumWebPickerOverrides(palette, resolved, !!disabled)')return undefined;
    if(ts.isPropertyAssignment(n)&&((n.name.getText(tree)==='className'&&n.initializer.getText(tree)==="'dutysync-semantic-date-picker'")||(ts.isStringLiteral(n.name)&&n.name.text==='data-duty-appearance'&&n.initializer.getText(tree)==='resolved')))return undefined;
    if(ts.isJsxExpression(n)&&n.expression&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(tree)==='React.createElement'&&n.expression.arguments[0]?.getText(tree)==="'style'"){
     const template=n.expression.arguments[2];
     if(!template||!ts.isTemplateExpression(template)||template.templateSpans.length!==1||template.templateSpans[0].expression.getText(tree)!=='palette.focus'||template.head.text!=='.dutysync-semantic-date-picker[data-duty-appearance="dark"]:focus-visible{outline:2px solid '||template.templateSpans[0].literal.text!==';outline-offset:2px;}')throw Error('Unreviewed picker CSS delta');
     return undefined;
    }
    if(ts.isJsxText(n)&&n.text.includes('\n')&&!n.text.trim())return undefined;
   }
   if(ts.isImportDeclaration(n)&&/\/(reviewedSurfaceAppearance|reviewedSurfaceSpecs|reviewedNoticeAppearance)$/.test(n.moduleSpecifier.text))return undefined;
   if(ts.isImportDeclaration(n)&&/\/EducationalActivitiesUI$/.test(n.moduleSpecifier.text)&&n.importClause?.namedBindings&&ts.isNamedImports(n.importClause.namedBindings)){
    const clause=n.importClause,bindings=clause.namedBindings;
    n=f.updateImportDeclaration(n,n.modifiers,f.updateImportClause(clause,clause.isTypeOnly,clause.name,f.updateNamedImports(bindings,bindings.elements.map(e=>e.name.text==='useEducationalStyles'?f.updateImportSpecifier(e,false,undefined,f.createIdentifier('educationalStyles')):e))),n.moduleSpecifier,n.attributes);
   }
   if(file==='app/educationalActivities/EducationalActivitiesUI.tsx'&&ts.isFunctionDeclaration(n)&&n.name?.text==='useEducationalStyles'){
    if(n.parameters.length!==0||n.body?.statements.length!==1||!ts.isReturnStatement(n.body.statements[0])||n.body.statements[0].expression?.getText(tree)!=='useReviewedSurface(educationalStyles, reviewedSurfaceSpecs.educationalShared).styles')throw Error('Unreviewed educational theme hook delta');
    return undefined;
   }
   if(file==='app/components/DutySyncModalAlert.tsx'&&ts.isImportDeclaration(n)&&/\/premiumAlertAppearance$/.test(n.moduleSpecifier.text))return undefined;
   if(file==='app/educationalActivities/EducationalManagementUI.tsx'&&ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(tree)==='managementStyles'&&d.initializer?.getText(tree)==='baseReviewedStyles')){
    assert.equal(n.declarationList.declarations.length,1);assert.ok(n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword));return undefined;
   }
   if(ts.isVariableStatement(n)){
    const ds=n.declarationList.declarations.filter(d=>!(d.name.getText(tree)==='appearance'&&d.initializer&&ts.isCallExpression(d.initializer)&&d.initializer.expression.getText(tree)==='useReviewedSurface')&&!(d.name.getText(tree)==='appearanceColor'&&d.initializer?.getText(tree)==='useAppearanceColor()')&&!(d.name.getText(tree)==='educationalStyles'&&d.initializer?.getText(tree)==='useEducationalStyles()')&&!(d.name.getText(tree)===paths.get(file)&&d.initializer?.getText(tree)==='appearance.styles')).map(d=>d.name.getText(tree)==='baseReviewedStyles'?f.updateVariableDeclaration(d,f.createIdentifier(paths.get(file)),d.exclamationToken,d.type,d.initializer):d);
    if(!ds.length)return undefined;n=f.updateVariableStatement(n,n.modifiers,f.updateVariableDeclarationList(n.declarationList,ds));
   }
   if(ts.isCallExpression(n)&&['appearance.color','appearanceColor'].includes(n.expression.getText(tree))){
    assert.equal(n.arguments.length,2,'Exact semantic foreground contract');assert.ok(safeToken(n.arguments[1]),'Only known semantic tokens and side-effect-free display conditions');return ts.visitNode(n.arguments[0],visit);
   }
   if(file==='app/educationalActivities/EducationalActivitiesUI.tsx'&&ts.isCallExpression(n)&&n.expression.getText(tree)==='resolveReviewedNoticeTone'&&n.arguments[0]?.getText(tree)==='educationalNoticeTone(title, message)')return n.arguments[0];
   // JSX color="#literal" and color={"#literal"} pass the same value. Normalize
   // syntax only, retaining every foreground value for before/after equality.
   if(ts.isJsxAttribute(n)&&['color','tintColor','placeholderTextColor'].includes(n.name.text)&&n.initializer&&ts.isStringLiteral(n.initializer))return f.updateJsxAttribute(n,n.name,f.createJsxExpression(undefined,f.createStringLiteral(n.initializer.text)));
   if(file==='app/components/DutySyncModalAlert.tsx'&&ts.isCallExpression(n)&&n.expression.getText(tree)==='adaptPremiumAlertTone'&&n.arguments[0]?.getText(tree)==='TONES[state.tone]')return n.arguments[0];
   if(file==='app/components/DutySyncModalAlert.tsx'&&ts.isArrayLiteralExpression(n)&&n.getText(tree)==='[state, appearance]')return f.createArrayLiteralExpression([f.createIdentifier('state')]);
   if(ts.isJsxAttribute(n)&&((n.name.text==='keyboardAppearance'&&n.initializer?.getText(tree)==="{appearance.resolved === 'dark' ? 'dark' : undefined}")||(n.name.text==='selectionColor'&&n.initializer?.getText(tree)==="{appearance.resolved === 'dark' ? appearance.palette.focus : undefined}")))return undefined;
   if(ts.isBlock(n))return f.createBlock(ts.visitNodes(n.statements,visit),true);
   if(ts.isStringLiteral(n))return f.createStringLiteral(n.text);
   return ts.visitEachChild(n,visit,ctx);
  }return n=>ts.visitNode(n,visit);
 }]);const result=printer.printFile(transform.transformed[0]);transform.dispose();return result;
}
module.exports={undo,paths,inputPaths,correctionPaths};
