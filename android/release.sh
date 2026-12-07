#!/bin/bash
# Builds a signed APK and publishes it on the HACCP server at /download.
# Raise versionCode and versionName in app/build.gradle.kts before a new release.
set -euo pipefail

cd "$(dirname "$0")"
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
# Published where the Zentrale serves /download (override with HACCP_PUBLISH).
PUBLISH=${HACCP_PUBLISH:-"$(cd .. && pwd)/public/download"}

./gradlew assembleRelease --no-daemon --console=plain -q

APK=app/build/outputs/apk/release/app-release.apk
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$APK"
NAME=$(grep -m1 'versionName' app/build.gradle.kts | sed -E 's/.*"(.*)".*/\1/')
CODE=$(grep -m1 'versionCode' app/build.gradle.kts | sed -E 's/[^0-9]*([0-9]+).*/\1/')
FILE="HACCP-$NAME.apk"

mkdir -p dist "$PUBLISH"
cp "$APK" "dist/$FILE"
# Each version gets its own file name, so a cached older download can never be served under it.
find "$PUBLISH" -name 'HACCP-*.apk' ! -name "$FILE" -delete
install -m 644 "$APK" "$PUBLISH/$FILE"
SIZE=$(stat -f %z "$APK")
SHA=$(shasum -a 256 "$APK" | cut -d' ' -f1)
printf '{"versionName":"%s","versionCode":%s,"file":"%s","size":%s,"sha256":"%s","builtAt":"%s"}\n' \
  "$NAME" "$CODE" "$FILE" "$SIZE" "$SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$PUBLISH/version.json"

echo "Published $FILE ($SIZE bytes) in $PUBLISH"
