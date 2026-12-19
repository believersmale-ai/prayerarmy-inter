# Prayer Army Check-in for Android

This native Android app starts in welcome/waiting mode. The gate attendant enters no code, approves nothing
and doesn't sign in. For the live app, an administrator privately provisions one
revocable credential per approved device using Android Enterprise/MDM managed app
configuration (gate_device_token). The APK contains no production credentials.
Without the assigned credential, the tablet shows an administrator-help message and
does not call the attendance API. The same authorized device works over Wi-Fi or
mobile data; network location by itself does not confer authorization. The church admin opens an attendance session in
Church Management. The gate checks the server roughly every five seconds while
foregrounded and displays Check in only when the server reports one eligible window.
It returns to waiting on close, conflicting sessions, or loss of connectivity.

The screen accepts an individual or group entrance and transmits a check-in only
with that current session ID, opening ID and fresh request UUID. An interrupted
submission may be retried unchanged. It cannot be transferred to a new session or
a reopened window. Confirmation is shown only after the server acknowledges saving.
An unconfirmed submission is stored encrypted for at most 30 minutes when resumed
or polled; no prior person's details are displayed. Personal form contents clear
after 90 seconds, on backgrounding, or if the attendance window changes. This is
self-reported attendance; the tablet does not authenticate a member or display
directory data or matching status. Staff review remains in the existing admin area.

## Build and test

Use SDK Platform 35, Build Tools 35.0.0 and JDK 21. Set ANDROID_HOME and put the
JDK on PATH. Run ./build.sh for a signed internal package that only reaches
the Android emulator's local fixture (10.0.2.2:38745). It never targets production. Install on a physical Android phone for an internal
USB rehearsal by building GATE_BUILD=internal-usb, running the local fixture and
mapping the device loopback with adb reverse tcp:38745 tcp:38745. This requires
access to the owner's Android device, Android platform-tools on the test host and
the owner's approval to use USB debugging. Use debugging on a trusted test
computer only and remove the mapping/revoke the debugging authorization afterward.
The APK uses an explicitly synthetic credential and a fixed loopback address.
It cannot submit to any real attendance server and must not be shared as live.
Run GATE_BUILD=verify-release ./build.sh to check exact unsigned production manifest
and configuration; it doesn't retain an APK, use secrets, or contact the server.

For emulator testing, start node test/mock-gate.cjs and install the internal APK.
On the host, POST to /fixture/open, /fixture/close, /fixture/next and
/fixture/drop-next-ack at http://127.0.0.1:38745 to simulate service changes and
lost acknowledgments. GET /fixture/count to confirm retries don't increase the
number of records. Use only clearly fictitious names and phone numbers. The
fixture supports just the Android emulator test and must not be deployed.

For a physical tablet, use an approved HTTPS staging backend with separate
test database, migration/configuration and a separate managed staging credential, then build with GATE_BUILD=staging
and GATE_STAGING_ORIGIN set to its actual HTTPS origin, no port or final slash.
Assign the staging token through the staging package’s managed configuration. This separate application ID refuses the production apex and www. The staging
key is ephemeral; uninstall any previous staging build first. Test waiting,
automatic open and close, closed then reopened same service, interruption and
retry, app restart, unconfirmed entry from an old window, privacy clearance,
member/visitor/group entries, staff review and screen pinning. Full kiosk lockdown
uses managed Android allowlisting; unmanaged tablets may prompt for screen pinning.

For distribution, GATE_BUILD=release requires a stable team-owned GATE_KEYSTORE,
GATE_KEY_ALIAS, GATE_STORE_PASSWORD and GATE_KEY_PASSWORD, supplied by a protected
environment outside the source tree. Increase GATE_VERSION_CODE on later builds.
The release app's HTTPS origin is https://prayerarmyinternational.com; Android TLS
trust applies, redirects are refused, cleartext and backups are disabled.
Minimum Android API 23. No iOS build is provided. Deploy and verify the real
backend and tablet flow before distribution; compiling does not prove a live connection.
