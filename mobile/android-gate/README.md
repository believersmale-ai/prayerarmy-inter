# Prayer Army Check-in for Android

The app requests access on first launch, shows a non-secret device request
reference, and waits. A named authorized Site Admin approves or declines that
exact reference in the administration console. On approval the app activates
automatically; gate attendants don't use a login, code, scan or managed configuration.
Approval is per installation and independent of each service. Unrecognized
or unapproved installs can't read current service state or submit attendance.
On decline, expiry or revocation the app stops and directs staff to the administrator;
it doesn't silently create a replacement request. Only approve a reference
that staff have verified on their own church device.

The app creates an independent random proof on first launch, stores it and the
approved credential in Android Keystore-backed encrypted storage, and sends
the relevant value only as Authorization over HTTPS. The approved credential
can be fetched by the original installation using a separate claim request.
No credentials are embedded in the APK. The same authorized tablet works over
either Wi-Fi or mobile data.

The gate follows open/close while foregrounded. Submitted attendance is
bound to the original session ID, window ID and request UUID. If the response
is interrupted, the app does not show success; the same request can be
retried only with the same device and service window. Forms clear after 90
seconds, submission, activity backgrounding, or window change. Staff review
stays in the Church Management console; the kiosk never receives the directory.

## Build and verify

Use Android SDK Platform 35, Build Tools 35.0.0 and JDK 21. Set ANDROID_HOME
and put the JDK on PATH. Run ./build.sh for the signed internal emulator
package. For a physical Android USB rehearsal use GATE_BUILD=internal-usb and
map device loopback with adb reverse tcp:38745 tcp:38745. Do that only with the
owner's trusted test device and consent, then remove mapping/debug authorization.
The internal packages only connect to a local test fixture, not the live app.

Start node test/mock-gate.cjs. On the host POST to /fixture/approve after
the app shows a synthetic device request. Also test /fixture/decline,
/fixture/expire and /fixture/revoke on isolated fresh installs. POST to
/fixture/open, /fixture/close or /fixture/next to manipulate sample service
windows. POST to /fixture/drop-next-claim and /fixture/drop-next-ack to
exercise interrupted approval and check-in responses. GET /fixture/count to
confirm retry counts once. All fixture controls and entries are synthetic.

For a physical tablet test with an isolated authorized HTTPS backend, choose
GATE_BUILD=staging, GATE_STAGING_ORIGIN and the separate staging app ID. Confirm
approval, local restart, two distinct devices, refusal of copied or revoked
device requests, no login, open and close, service reopening, duplicate retry,
device privacy and authorized staff review. A qualified real device install is
not implied by a locally compiled APK.

GATE_BUILD=verify-release ./build.sh checks the exact unsigned release
configuration without retaining a production file. Release requires protected
team-owned GATE_KEYSTORE, GATE_KEY_ALIAS, GATE_STORE_PASSWORD and GATE_KEY_PASSWORD;
increment version for each new release. Android 6.0/API 23 minimum. The APK
targets only https://prayerarmyinternational.com in production, rejects
redirects, and disables cleartext and backups. Do not distribute before
server deployment, Android device testing, and stable release signing.

The authenticated current-status response can also include optional
`display:{title,message,notice}` containing bounded plain text. The app displays
it on the authorized welcome / waiting screens during a successful online status
poll. Text is rechecked locally. Missing or invalid values fall back independently
to the built-in welcome and no notice. Offline messages, approval notices,
check-in controls, privacy language and confirmation remain native and unchanged.
No downloaded scripts, HTML, WebView, or self-update mechanism is involved.

Church check-in can optionally send an aggregate headcount broken down as adult
men, adult women, children and not specified. Leaving it off works exactly as
before. In group mode, unspecific counts are calculated from the remainder
after completed categories. The kiosk collects one adult contact, never children's
names or ages. Category counts travel in the originally encrypted retry payload
and cannot change after submission until a fresh check-in starts.
