#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk:?Set ANDROID_HOME for SDK 35.}"
tools="$sdk/build-tools/35.0.0"; platform="$sdk/platforms/android-35/android.jar"
version=${GATE_VERSION_CODE:-3}
[[ "$version" =~ ^[1-9][0-9]{0,9}$ ]] && (( version <= 2100000000 )) || { echo "Invalid version code."; exit 1; }
mode=${GATE_BUILD:-internal}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/prayer-army-gate.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$tmp/dex"
verify_only=false
local_fixture=false
fixture_credential=""
case "$mode" in
  internal|internal-usb)
    package=org.prayerarmy.gate.internal; origin=http://10.0.2.2:38745; internal=true; local_fixture=true
    if [ "$mode" = internal-usb ]; then package=org.prayerarmy.gate.internal.usb; origin=http://127.0.0.1:38745; fi
    fixture_credential=$(printf '%043d' 0 | tr '0' 'b')
    sed 's/android:usesCleartextTraffic="false"/android:usesCleartextTraffic="true"/;s/@string\/app_name/Prayer Army Check-in (Test)/' AndroidManifest.xml > "$tmp/AndroidManifest.xml"
    keytool -genkeypair -noprompt -keystore "$tmp/test.jks" -storepass android -keypass android -alias internal -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Prayer Army Gate Local Test' >/dev/null 2>&1
    signer=( --ks "$tmp/test.jks" --ks-key-alias internal --ks-pass pass:android --key-pass pass:android )
    ;;
  staging)
    package=org.prayerarmy.gate.staging; internal=true
    origin="${GATE_STAGING_ORIGIN:?Set an HTTPS staging origin, without port or trailing slash.}"
    [[ "$origin" =~ ^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "Invalid HTTPS staging origin."; exit 1; }
    [[ "$origin" != https://prayerarmyinternational.com && "$origin" != https://www.prayerarmyinternational.com ]] || { echo "Staging cannot target production."; exit 1; }
    sed 's/@string\/app_name/Prayer Army Check-in (Staging)/' AndroidManifest.xml > "$tmp/AndroidManifest.xml"
    keytool -genkeypair -noprompt -keystore "$tmp/staging.jks" -storepass android -keypass android -alias staging -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Prayer Army Gate Staging Test' >/dev/null 2>&1
    signer=( --ks "$tmp/staging.jks" --ks-key-alias staging --ks-pass pass:android --key-pass pass:android )
    ;;
  release|verify-release)
    package=org.prayerarmy.gate; origin=https://prayerarmyinternational.com; internal=false
    cp AndroidManifest.xml "$tmp/AndroidManifest.xml"
    if [ "$mode" = verify-release ]; then verify_only=true; mode=release; else
    : "${GATE_KEYSTORE:?Stable release keystore is required.}"
    : "${GATE_KEY_ALIAS:?Missing key alias.}"
    : "${GATE_STORE_PASSWORD:?Missing store password.}"
    : "${GATE_KEY_PASSWORD:?Missing key password.}"
    signer=( --ks "$GATE_KEYSTORE" --ks-key-alias "$GATE_KEY_ALIAS" --ks-pass env:GATE_STORE_PASSWORD --key-pass env:GATE_KEY_PASSWORD )
    fi
    ;;
  *) echo "Use GATE_BUILD=internal, internal-usb, staging, verify-release, or release."; exit 1;;
esac
cat > "$tmp/BuildConfig.java" <<JAVA
package org.prayerarmy.gate;
final class BuildConfig {
    static final boolean INTERNAL = $internal;
    static final boolean LOCAL_FIXTURE = $local_fixture;
    static final String FIXTURE_CREDENTIAL = "$fixture_credential";
    static final String ORIGIN = "$origin";
}
JAVA
"$tools/aapt2" compile --dir res -o "$tmp/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$tmp/AndroidManifest.xml" --rename-manifest-package "$package" --custom-package org.prayerarmy.gate --java "$tmp" --min-sdk-version 23 --target-sdk-version 35 --version-code "$version" --version-name "1.0.$version-$mode" -o "$tmp/unsigned.apk" "$tmp/resources.zip"
javac --release 8 -classpath "$platform" -d "$tmp/classes" "$tmp/BuildConfig.java" "$tmp/org/prayerarmy/gate/R.java" src/org/prayerarmy/gate/*.java
jar cf "$tmp/classes.jar" -C "$tmp/classes" .
"$tools/d8" --release --min-api 23 --lib "$platform" --output "$tmp/dex" "$tmp/classes.jar"
zip -q -j -0 "$tmp/unsigned.apk" "$tmp/dex/classes.dex"
"$tools/zipalign" -f -P 16 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
if $verify_only; then
    "$tools/zipalign" -c -P 16 4 "$tmp/aligned.apk"
    "$tools/aapt" dump badging "$tmp/aligned.apk" > "$tmp/badging"
    grep -F "package: name='org.prayerarmy.gate'" "$tmp/badging"
    grep -F "sdkVersion:'23'" "$tmp/badging"
    grep -F "targetSdkVersion:'35'" "$tmp/badging"
    grep -F "launchable-activity: name='org.prayerarmy.gate.GateActivity'" "$tmp/badging"
    "$tools/aapt" dump xmltree "$tmp/aligned.apk" AndroidManifest.xml > "$tmp/xml"
    grep -E 'usesCleartextTraffic.*0x0$' "$tmp/xml"
    grep -E 'allowBackup.*0x0$' "$tmp/xml"
    grep -F 'android.content.APP_RESTRICTIONS' "$tmp/xml"
    echo "Unsigned release compile and Android manifest verified. No release artifact retained."
    exit 0
fi
"$tools/apksigner" sign "${signer[@]}" --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose "$tmp/signed.apk"
"$tools/zipalign" -c -P 16 4 "$tmp/signed.apk"
"$tools/aapt" dump badging "$tmp/signed.apk" > "$tmp/badging"
grep -F "package: name='$package'" "$tmp/badging"
grep -F "launchable-activity: name='org.prayerarmy.gate.GateActivity'" "$tmp/badging"
mkdir -p dist
cp "$tmp/signed.apk" "dist/Prayer-Army-Check-in-$mode.apk"
(cd dist && sha256sum "Prayer-Army-Check-in-$mode.apk" > "Prayer-Army-Check-in-$mode.apk.sha256")
