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

has('function SwapApprovalCard', 'Swap approval card remains present');
has('<Text style={s.cardTitle}>Shift Swap</Text>', 'card keeps Shift Swap title');
lacks("<Text numberOfLines={1} style={s.cardSub}>{item.fromUserName || item.fromUserId}  ⇄  {item.toUserName || item.toUserId}</Text>", 'duplicate participant subtitle is removed');
has('<Text style={s.exchangeLabel}>REQUESTER</Text>', 'Requester label remains');
has('<Text style={s.exchangeLabel}>RECEIVER</Text>', 'Receiver label remains');
has("<Text numberOfLines={2} style={s.exchangeName}>{item.fromUserName || item.fromUserId || 'Employee'}</Text>", 'Requester name is promoted into exchange area');
has("<Text numberOfLines={2} style={[s.exchangeName, s.exchangeNameRight]}>{item.toUserName || item.toUserId || 'Employee'}</Text>", 'Receiver name is promoted into exchange area');
has("exchangeName: { color: colors.text, fontSize: 14, lineHeight: 17, fontWeight: '900', marginTop: 4, minHeight: 34 }", 'participant names use readable two-line typography');
has("exchangeNameRight: { textAlign: 'right' }", 'receiver name aligns with receiver column');
has("exchangeValue: { color: colors.text, fontSize: 13, lineHeight: 17", 'shift type is visually secondary to participant name');
has("finalizeSwapDecision(item.id, decision, verificationStatus)", 'canonical swap decision service remains unchanged');
has("where('status', '==', 'pending_supervisor')", 'pending swap approval query remains unchanged');
has('onPress={onApprove}', 'Approve action remains wired');
has('onPress={onReject}', 'Reject action remains wired');
has('REQUEST_TOUCH_HIT_SLOP', 'existing touch target protection remains');

console.log(`PASS: Requests swap approval card micro polish smoke (${assertions} assertions).`);
