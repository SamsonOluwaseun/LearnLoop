#!/usr/bin/env bash
# Adds MediaPipe's pose model (Apache-2.0, about 5.5 MB) that Star Runners needs for camera play.
# A Chrome extension may not download models while it runs, so the file has to be inside the extension folder.
set -euo pipefail
cd "$(dirname "$0")/.."
f=extension/games/star-runners/vendor/mediapipe/pose_landmarker_lite.task
curl -fL -o "$f" https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
unzip -l "$f" >/dev/null && echo "Added $f ($(du -h "$f" | cut -f1))"
