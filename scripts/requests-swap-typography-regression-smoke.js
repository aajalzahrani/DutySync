'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const requestScreens = [
  'app/RequestsScreen.tsx',
  'app/NewRequestScreen.tsx',
  'app/RequestDetailsScreen.tsx',
  'app/SwapRequestScreen.tsx',
  'app/SwapInboxScreen.tsx',
  'app/SwapApprovalsScreen.tsx',
  'app/SwapRejectionReasonPanel.tsx',
  'app/RequestSettingsScreen.tsx',
];

let checks = 0;
function check(condition, label) {
  assert.ok(condition, label);
  checks += 1;
}
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function has(source, text, label) {
  check(source.includes(text), label);
}
function lacks(source, text, label) {
  check(!source.includes(text), label);
}

const sources = new Map(requestScreens.map((rel) => [rel, read(rel)]));

for (const rel of requestScreens) {
  const source = sources.get(rel);
  check(source.length > 1000, `${rel} is present and non-empty`);
  const fontSizes = [...source.matchAll(/fontSize:\s*([0-9]+(?:\.[0-9]+)?)/g)].map((match) => Number(match[1]));
  check(fontSizes.length > 0, `${rel} contains explicit typography tokens`);
  check(fontSizes.every((size) => size >= 10), `${rel} has no literal font size below 10pt`);
}

const requests = sources.get('app/RequestsScreen.tsx');
has(requests, 'RequestsWorkspaceHero', 'Requests workspace hero remains');
has(requests, 'Choose a Request', 'Requests quick-create workspace remains');
has(requests, 'Swap Inbox', 'Requests swap inbox entry remains');
has(requests, "navigation.navigate('NewRequest'", 'Vacation/Days Off creation navigation remains');
has(requests, "navigation.navigate('SwapRequest'", 'Shift Swap navigation remains');
has(requests, "navigation.navigate('RequestDetails'", 'Request Details navigation remains');
has(requests, "orderBy('updatedAt', 'desc'), limit(100)", 'Requests Swap Center reads the recent swap stream');
has(requests, "item.status === 'pending_supervisor'", 'Requests Swap Center keeps server status as the action gate');
has(requests, 'finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote)', 'Requests embedded swap decisions remain canonical with a customer-facing reason code');
has(requests, 'SwapCommandControls', 'Requests includes the premium Operation Swap Center controls');
has(requests, 'canonicalSwapTimeline', 'Requests keeps legacy duplicate timeline display canonical');

const create = sources.get('app/NewRequestScreen.tsx');
has(create, "requestType === 'vacation'", 'Vacation creation branch remains');
has(create, "requestType === 'days_off'", 'Days Off creation branch remains');
has(create, 'adjustedToOperationalWeek', 'Vacation operational-range contract remains');
has(create, "requestType: requestLabel(requestType)", 'Stored request type mapping remains');
has(create, "status: 'Pending'", 'New request status remains Pending');
has(create, 'Review Request', 'Creation review stage remains');

const details = sources.get('app/RequestDetailsScreen.tsx');
has(details, 'Request Timeline', 'Request Details timeline remains');
has(details, 'Operational Range', 'Operational range presentation remains');
lacks(details, 'finalizeSwapDecision(', 'Request Details remains read-only for swap decisions');

const swapRequest = sources.get('app/SwapRequestScreen.tsx');
has(swapRequest, 'Smart Matches', 'Smart Shifter matches remain');
has(swapRequest, 'Manual Swap', 'Manual Swap mode remains');
has(swapRequest, 'smartShiftType', 'Smart Shifter same-shift guard remains wired');
has(swapRequest, 'useSwapSuggestions(', 'Smart Shifter suggestion hook remains');
has(swapRequest, 'createSwapRequest', 'Swap creation still uses callable service');

const inbox = sources.get('app/SwapInboxScreen.tsx');
has(inbox, "import { LinearGradient } from 'expo-linear-gradient';", 'Swap Inbox premium gradient hero is present');
has(inbox, 'SwapInboxHero', 'Swap Inbox hero component is present');
has(inbox, 'SwapExchangeCanvas', 'Swap Inbox exchange canvas is present');
has(inbox, 'MY SHIFT', 'Swap Inbox My Shift identity is present');
has(inbox, 'THEIR SHIFT', 'Swap Inbox Their Shift identity is present');
has(inbox, 'Needs Action', 'Swap Inbox action metric is present');
has(inbox, "respondToSwap(item.id, 'accept')", 'Swap Inbox accept remains canonical');
has(inbox, "respondToSwap(item.id, 'reject', reason)", 'Swap Inbox reject remains canonical with a customer-facing reason code');
has(inbox, "where('toUserId', '==', employeeId)", 'Swap Inbox received query remains');
has(inbox, "where('fromUserId', '==', employeeId)", 'Swap Inbox sent query remains');
lacks(inbox, "updateDoc(doc(db, 'swaps'", 'Swap Inbox does not directly update swap documents');
lacks(inbox, "addDoc(collection(db, 'swaps'", 'Swap Inbox does not directly create swap documents');
check(!/<PremiumCard[^>]*style=\{\[/.test(inbox), 'Swap Inbox PremiumCard styles satisfy the ViewStyle contract');

const approvals = sources.get('app/SwapApprovalsScreen.tsx');
has(approvals, "import { LinearGradient } from 'expo-linear-gradient';", 'Swap Approvals premium gradient hero is present');
has(approvals, 'ApprovalsHero', 'Swap Approvals hero component is present');
has(approvals, 'ApprovalExchange', 'Swap Approvals exchange canvas is present');
has(approvals, 'Swap Auto Approval', 'Owner Swap Auto Approval control remains');
has(approvals, 'Smart Shifter Only', 'Auto Approval Smart-only rule remains visible');
has(approvals, '1-Hour Cutoff', 'Auto Approval cutoff remains visible');
has(approvals, 'Different Dates', 'Auto Approval same-date guard remains visible');
has(approvals, "where('status', '==', 'pending_supervisor')", 'Swap Approvals pending query remains');
has(approvals, 'finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote)', 'Swap Approvals decision remains canonical');
has(approvals, 'setSwapAutoApprovalEnabled(enabled, verificationStatus)', 'Owner Auto Approval write remains canonical');
has(approvals, 'Recent Swap History', 'Operation swap history remains');
has(approvals, "approvalMode === 'on_call'", 'On-call approval mode remains');
has(approvals, "approvalMode === 'operation'", 'Operation approval mode remains');
has(approvals, "route?.params?.presentation === 'web'", 'Web portal presentation contract remains');
lacks(approvals, "updateDoc(doc(db, 'swaps'", 'Swap Approvals does not directly update swap documents');
lacks(approvals, "addDoc(collection(db, 'swaps'", 'Swap Approvals does not directly create swap documents');
check(!/<PremiumCard[^>]*style=\{\[/.test(approvals), 'Swap Approvals PremiumCard styles satisfy the ViewStyle contract');

const settings = sources.get('app/RequestSettingsScreen.tsx');
has(settings, 'Request Settings', 'Request Settings identity remains');
has(settings, 'Vacation', 'Vacation settings remain');
has(settings, 'Days Off', 'Days Off settings remain with polished casing');
has(settings, 'Maximum Days', 'Days Off duration control remains');
has(settings, 'Manual Close', 'Manual close precedence control remains');
has(settings, 'EFFECTIVE POLICY', 'effective request-policy preview remains');
has(settings, 'Save ', 'Settings save action remains');
has(settings, "doc(db, 'settings', 'requestPolicy')", 'requestPolicy document contract remains');
has(settings, 'periods: aliases', 'periods aliases remain');
has(settings, 'periodSettings: aliases', 'periodSettings aliases remain');

console.log(`PASS: Requests swap UX + typography regression smoke (${checks} assertions).`);
