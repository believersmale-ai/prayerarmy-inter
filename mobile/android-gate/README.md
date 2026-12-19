# Prayer Army Check-in (Android)

Dedicated Android kiosk, not a WebView. Staff create a one-time service setup code in
Church Management Attendance → Gate devices. The kiosk pairs using that code;
staff must not sign into the admin console on the gate device. Staff review arrivals
under Attendance. This app only receives a uniform receipt; it never receives the
directory, membership classification, admin data, or previously submitted details.

## Build and verify

Android SDK Platform 35, SDK Build Tools 35.0.0, and JDK 21 are required. Export
`ANDROID_HOME` and put the JDK binaries on `PATH`. Run `./build.sh` for the default
**internal-only** Android APK. It has an independent package, an ephemeral test key,
and can only contact the localhost emulator fixture at `10.0.2.2:38745`. The internal
APK cannot pair with the production system and must not be given to a live client.

For an Android emulator, start `node test/mock-gate.cjs`, install the internal APK, and
enter 43 lowercase a characters as the synthetic pairing code. Test member and visitor
check-ins, group count, one-time pairing, interrupted submission/trustworthy retry,
an app restart after an unconfirmed request, idle clearance, Android display scaling,
screen pinning, and whether the backend register shows exactly one entry after retry.
Never use real names or numbers in any fixture.

For a real tablet rehearsal, build with `GATE_BUILD=staging` and
`GATE_STAGING_ORIGIN=https://your-approved-staging-origin` after confirming that origin
has an isolated test database, a real trusted TLS certificate, and the gate migration
and feature enabled. This package is `org.prayerarmy.gate.staging`; it refuses the
production domain and has no HTTP allowance. The staging build uses an ephemeral
test key, so uninstall any prior staging APK before installing a new one.

`GATE_BUILD=verify-release ./build.sh` compiles and checks the exact release app
ID, launcher, min/target SDK and privacy-related manifest flags, then discards the
unsigned package. It requires no signing secrets and never contacts the server.

Release builds require `GATE_BUILD=release`, a stable team-owned `GATE_KEYSTORE`,
`GATE_KEY_ALIAS`, `GATE_STORE_PASSWORD` and `GATE_KEY_PASSWORD`; supply them from a
protected environment outside the source repository. Increment `GATE_VERSION_CODE`
for each release. Release uses the pinned production **origin** (normal Android TLS
trust, no redirects) `https://prayerarmyinternational.com` with no HTTP option.

## Go-live gate

* Deploy the backend and migration, enable the feature after review, and verify staff
  have revocation, pairing and register tools. Reject any requirement to leave staff
  credentials or browser sessions on the tablet.
* Check in synthetic entries on **staging first** (including duplicate/no-network,
  pairing expiry, device revocation, household, anonymous receipt, and access controls).
* Install on the intended Android tablet and verify persistent screen pinning. Full
  kiosk lockdown requires a managed Android device that allowlists the application;
  on unmanaged devices Android may display a screen-pinning prompt or require settings.
* Only distribute the signed release after the live pairing and attendance path is
  confirmed with authorized data and a separate test service where appropriate.
  The live backend is a dependency; compiling the APK does not prove connectivity.
* Minimum Android API 23. No iOS/iPad build is provided here.

Pending submissions are kept encrypted with an Android Keystore-backed AES key and
the same UUID, without displaying any prior personal data. The app accepts only
the backend's successful uniform receipt. Pending data is cleared on confirmation;
if still unconfirmed it can be retried within 30 minutes. Past that age the app
drops local details and asks the usher to check the register. There is no offline
success state. The screen clears personal data after submission or form inactivity.
