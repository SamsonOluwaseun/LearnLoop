# MediaPipe body tracking for Star Runners

- `vision_bundle.mjs` and `wasm/vision_wasm_internal.*` come unchanged from the npm package `@mediapipe/tasks-vision` 0.10.14 by Google (Apache-2.0, see `LICENSE`). Only the source-map comment at the end of `vision_bundle.mjs` was removed. The non-SIMD fallback files are left out to save 9 MB, because every Chrome version LearnLoop supports (116 and later) runs the SIMD version.
- `pose_landmarker_lite.task` is Google's MediaPipe Pose Landmarker (lite, float16) model, Apache-2.0, unchanged. 5,777,746 bytes, SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. `scripts/fetch-pose-model.sh` downloads it again if needed. Without it, Star Runners still works with the keyboard and says the body tracking file is missing.

Everything runs inside the extension. Nothing is downloaded while playing and no camera picture leaves the laptop.
