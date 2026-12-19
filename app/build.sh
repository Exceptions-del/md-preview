#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SDK=/usr/lib/android-sdk
BT="$SDK/build-tools/29.0.3"
JAR="${ANDROID_JAR:-$ROOT/.android.jar}"
OUT="$ROOT/build"
KEYSTORE="$ROOT/mdviewer.keystore"
VERSION_CODE="${VERSION_CODE:-5}"
VERSION_NAME="${VERSION_NAME:-1.4}"
APK="$ROOT/md-preview-${VERSION_NAME}.apk"

if [ ! -f "$JAR" ]; then
    echo "缺少 android.jar：$JAR（设置 ANDROID_JAR 环境变量）" >&2
    exit 1
fi

echo "[0/7] assets"
node "$ROOT/tools/make-assets.mjs"

rm -rf "$OUT"
mkdir -p "$OUT/compiled" "$OUT/classes" "$OUT/gen"

echo "[1/7] aapt2 compile"
"$BT/aapt2" compile --dir "$ROOT/res" -o "$OUT/compiled/res.zip"

echo "[2/7] aapt2 link"
"$BT/aapt2" link \
    -o "$OUT/base.apk" \
    -I "$JAR" \
    --manifest "$ROOT/AndroidManifest.xml" \
    --java "$OUT/gen" \
    -A "$ROOT/assets" \
    --min-sdk-version 24 \
    --target-sdk-version 33 \
    --version-code "$VERSION_CODE" \
    --version-name "$VERSION_NAME" \
    "$OUT/compiled/res.zip"

echo "[3/7] javac"
find "$ROOT/src" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$JAR" \
    -encoding UTF-8 -d "$OUT/classes" @"$OUT/sources.txt"

echo "[4/7] dx"
"$BT/dx" --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/classes"

echo "[5/7] package"
(cd "$OUT" && zip -q -j base.apk classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "[6/7] sign"
if [ ! -f "$KEYSTORE" ]; then
    keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
        -alias mdviewer -keyalg RSA -keysize 2048 -validity 10000 \
        -dname "CN=MarkdownPreview, O=DSH, C=CN" -storetype PKCS12 >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android \
    --key-pass pass:android --out "$APK" "$OUT/aligned.apk"
"$BT/apksigner" verify --verbose "$APK"

echo "[7/7] optional copy"
DEST_DIR="${DEST_DIR:-}"
if [ -n "$DEST_DIR" ] && [ -d "$DEST_DIR" ]; then
    cp "$APK" "$DEST_DIR/md-preview-${VERSION_NAME}.apk"
    echo "copied: $DEST_DIR/md-preview-${VERSION_NAME}.apk"
fi
echo "APK: $APK"
