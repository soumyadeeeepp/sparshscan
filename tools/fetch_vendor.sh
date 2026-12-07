#!/usr/bin/env bash
# Optional: download MediaPipe (Apache 2.0) into vendor/ and models/ so the app
# works fully offline. Without these files the app loads the same versions
# from jsDelivr and Google's model storage automatically.
set -euo pipefail
cd "$(dirname "$0")/.."
VER=1.2.3
tmp=$(mktemp -d)
( cd "$tmp" && npm pack "@mediapipe/tasks-vision@$VER" >/dev/null && tar xzf ./*.tgz )
mkdir -p vendor/mediapipe/wasm models
cp "$tmp/package/vision_bundle.mjs" vendor/mediapipe/vision_bundle.js
cp "$tmp/package/wasm/vision_wasm_internal.js" "$tmp/package/wasm/vision_wasm_internal.wasm" vendor/mediapipe/wasm/
echo "$VER" > vendor/mediapipe/VERSION
curl -fsSL -o models/face_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
rm -rf "$tmp"
echo "Done: vendor/mediapipe and models/face_landmarker.task are in place."
