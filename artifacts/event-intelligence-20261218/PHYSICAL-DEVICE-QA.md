# B138 device and real-push acceptance (pending)

Use the frozen `f0c862e` source with an existing B138-compatible development client. Connect only isolated test accounts and synthetic Events. Do not publish OTA, build a production binary, or notify employees. Record device model, OS, build 138, runtime `1.28.88`, channel, test role, time, screenshot or recording, expected/actual result, and failure log.

| Test | Steps | Expected result | Failure record |
| --- | --- | --- | --- |
| Physical Android | Install the compatible local client on a test Android device; visit Needs Action, Under Review, Live, My Events and History with a scoped test account. Open an Event; use search, filter, action sheet, bulk selection, keyboard and back gesture. | Only permitted Events appear; actions match the role; no clipped text or raw error; detail and back navigation work. | Capture screen and Android log with role, synthetic Event ID and exact step. |
| Native iOS | Use the compatible local client on a test iPhone; repeat synthetic Event navigation, detail, action, font scaling, keyboard and back gesture. | Same scope and action authority as Android; native detail and sheet render correctly. | Capture screen and iOS device log with role, fixture and exact step. |
| Real push and interactive action | Register a test-only device token for a test account. Trigger one synthetic Event notification to that account. Open it from foreground, background and cold start; perform only an authorized test action. | Correct account and Event open once; unauthorized account cannot view or act; result is idempotent and reflected in Events. | Capture notification, route, result and test device/server logs. Never send to employee devices. |

The local Android emulator and Android/iOS exports do not satisfy these device-dependent checks.
