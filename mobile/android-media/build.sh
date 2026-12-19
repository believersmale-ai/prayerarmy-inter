#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk:?Set ANDROID_HOME}"
tools="$sdk/build-tools/35.0.0"; platform="$sdk/platforms/android-35/android.jar"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$tmp/dex" dist
mode="${MEDIA_BUILD:-verify-release}"
case "$mode" in
  verify-release|release)
    package=org.prayerarmy.media; origin=https://prayerarmyinternational.com
    cp AndroidManifest.xml "$tmp/AndroidManifest.xml"
    ;;
  internal)
    package=org.prayerarmy.media.internal; origin=http://10.0.2.2:38746
    sed 's/android:usesCleartextTraffic="false"/android:usesCleartextTraffic="true"/; s/android:label="Prayer Army Media"/android:label="Prayer Army Media (Local Test)"/' AndroidManifest.xml > "$tmp/AndroidManifest.xml"
    keytool -genkeypair -noprompt -keystore "$tmp/test.jks" -storepass android -keypass android -alias internal -keyalg RSA -keysize 2048 -validity 365 -dname 'CN=Prayer Army Media Local Test' >/dev/null 2>&1
    ;;
  *) echo "Use MEDIA_BUILD=internal, verify-release, or release"; exit 1;;
esac
cat > "$tmp/BuildConfig.java" <<JAVA
package org.prayerarmy.media;
final class BuildConfig { static final String ORIGIN = "$origin"; }
JAVA
"$tools/aapt2" compile --dir res -o "$tmp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$tmp/AndroidManifest.xml" --rename-manifest-package "$package" --custom-package org.prayerarmy.media --java "$tmp" --min-sdk-version 23 --target-sdk-version 35 --version-code 1 --version-name "1.0-$mode" -o "$tmp/unsigned.apk" "$tmp/res.zip"
javac --release 8 -classpath "$platform" -d "$tmp/classes" "$tmp/BuildConfig.java" "$tmp/org/prayerarmy/media/R.java" src/org/prayerarmy/media/*.java
jar cf "$tmp/classes.jar" -C "$tmp/classes" .
"$tools/d8" --release --min-api 23 --lib "$platform" --output "$tmp/dex" "$tmp/classes.jar"
zip -q -j -0 "$tmp/unsigned.apk" "$tmp/dex/classes.dex"
"$tools/zipalign" -f -P 16 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
badging=$("$tools/aapt" dump badging "$tmp/aligned.apk")
printf '%s\n' "$badging" | grep -E "package: name='\$package'|launchable-activity: name='org.prayerarmy.media.MediaActivity'|sdkVersion|targetSdkVersion"
"$tools/zipalign" -c -P 16 4 "$tmp/aligned.apk"
if [ "$mode" = verify-release ]; then
    "$tools/aapt" dump xmltree "$tmp/aligned.apk" AndroidManifest.xml | grep -E 'allowBackup.*0x0$|usesCleartextTraffic.*0x0$'
    echo "Unsigned HTTPS release compile verified. No release signed."
    exit
fi
if [ "$mode" = internal ]; then
  signer=(--ks "$tmp/test.jks" --ks-key-alias internal --ks-pass pass:android --key-pass pass:android)
else
  : "${MEDIA_KEYSTORE:?Stable Media release keystore required}"
  : "${MEDIA_KEY_ALIAS:?Key alias required}"
  : "${MEDIA_STORE_PASSWORD:?Store password required}"
  : "${MEDIA_KEY_PASSWORD:?Key password required}"
  signer=(--ks "$MEDIA_KEYSTORE" --ks-key-alias "$MEDIA_KEY_ALIAS" --ks-pass env:MEDIA_STORE_PASSWORD --key-pass env:MEDIA_KEY_PASSWORD)
fi
"$tools/apksigner" sign "${signer[@]}" --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose "$tmp/signed.apk"
cp "$tmp/signed.apk" "dist/Prayer-Army-Media-$mode.apk"
(cd dist && sha256sum "Prayer-Army-Media-$mode.apk" > "Prayer-Army-Media-$mode.apk.sha256")
