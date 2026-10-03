const fs = require('fs');
const path = require('path');

const root = process.cwd();
const file = path.join(root, 'app', 'RequestsScreen.tsx');
if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);
const source = fs.readFileSync(file, 'utf8');

let assertions = 0;
function ok(condition, message) {
  assertions += 1;
  if (!condition) throw new Error(`FAIL ${assertions}: ${message}`);
}
function has(text, message) { ok(source.includes(text), message); }
function lacks(text, message) { ok(!source.includes(text), message); }

has('function SwapCommandCard', 'Swap command card remains present');
has("<Text numberOfLines={1} style={s.cardTitle}>{item.requestCode || 'Shift Swap'}</Text>", 'human-friendly request code is the card title');
has("{linked ? 'LINKED' : 'SINGLE'}", 'card labels the request shape explicitly');
has("label={smart ? 'Smart' : 'Manual'}", 'card keeps Smart or Manual classification');
has("label={linked ? 'Linked' : 'Single'}", 'card keeps Single or Linked classification');
has('label="Auto Approved"', 'auto-approved requests get a clear premium badge');
has('<Text style={s.exchangeLabel}>EMPLOYEE A</Text>', 'Single card keeps Employee A explicit');
has('<Text style={s.exchangeLabel}>EMPLOYEE B</Text>', 'Single card keeps Employee B explicit');
has("<Text numberOfLines={2} style={s.exchangeName}>{item.fromUserName || item.fromUserId || 'Employee'}</Text>", 'Requester name is promoted into exchange area');
has("<Text numberOfLines={2} style={[s.exchangeName, s.exchangeNameRight]}>{item.toUserName || item.toUserId || 'Employee'}</Text>", 'Receiver name is promoted into exchange area');
has('function LinkedCommandCanvas', 'Linked Swap gets one graphical command-center card');
has("{Math.min(summary.accepted, summary.required)}/{summary.required}", 'Linked card exposes acceptance progress visually');
has("{accepted ? 'Accepted' : rejected ? 'Declined' : 'Waiting'}", 'Linked legs use customer-facing response states');
has("{leg.yourShiftCode || leg.yourShiftType || 'Shift'}", 'Linked card surfaces the originating shift code');
has("{leg.colleagueShiftCode || leg.colleagueShiftType || 'Shift'}", 'Linked card surfaces the receiving shift code');
has('WHY FINAL REVIEW', 'actionable cards explain why final review is needed');
has('SMART APPROVAL', 'auto-approved cards explain the smart outcome');
has('Approved automatically', 'auto-approved cards use customer-facing language');
has('SwapRejectionReasonPanel', 'Operation decline uses the shared premium rejection reason experience');
has('operationRejectionNote', 'Decision note remains visible in the command card after rejection');
has('swapReviewPresentation(item)', 'friendly review reason is visible on actionable cards');
has('SwapJourney', 'premium request journey remains available');
has('Progress & decision history', 'journey title is clear and non-technical');
has('REQUEST_TOUCH_HIT_SLOP', 'existing touch target protection remains');
has("orderBy('updatedAt', 'desc'), limit(100)", 'Swap Center keeps one bounded recent swap stream');
has("item.status === 'pending_supervisor'", 'only actual action-needed cards expose Operation decisions');
has('onPress={onApprove}', 'Approve action remains wired');
has('onPress={() => setRejectOpen((current) => !current)}', 'Decline opens the inline reason picker');
has('finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote)', 'canonical decision service receives the friendly reason code');
lacks('Dashboard Sync:', 'internal sync terminology stays out of the customer experience');
lacks('Legacy Reconciled', 'legacy implementation terminology stays out of the customer experience');

console.log(`PASS: Requests swap approval card micro polish smoke (${assertions} assertions).`);
