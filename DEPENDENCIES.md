# Dependencies and assets

LearnLoop's learning has no runtime code dependencies. The Star Runners game includes two libraries. Everything ships inside the extension folder and nothing is downloaded while it runs.

| Asset | Where | Licence | Notes |
|---|---|---|---|
| Montserrat (500, 700, 800, Latin) | `extension/fonts/` | SIL Open Font Licence 1.1 | From the `@fontsource/montserrat` 5.3.0 package. Brand typeface named in the Samlytics guidelines. |
| Samlytics Data Services logo | `extension/brand/`, `extension/icons/` | Owned by Samlytics Data Services, not open source | Used with the owner's permission. |
| Emoji pictures | Not bundled | Drawn by the Windows emoji font | Look different on other systems. |
| Reading voices | Not bundled | Installed Windows voices | Used through `chrome.tts`. |
| three.js r170 | `extension/games/star-runners/three.min.js` | MIT | 3D drawing for Star Runners. Copyright 2010-2024 Three.js Authors. |
| MediaPipe Tasks Vision 0.10.14 | `extension/games/star-runners/vendor/mediapipe/` | Apache-2.0 | Body tracking for Star Runners, from the `@mediapipe/tasks-vision` npm package. SIMD build only. |
| MediaPipe Pose Landmarker lite model | `extension/games/star-runners/vendor/mediapipe/pose_landmarker_lite.task` | Apache-2.0 | Added with `scripts/fetch-pose-model.sh`. Google's published model, unchanged. |

Development only (not shipped): Node.js test runner, Python Playwright for the end-to-end test, ffmpeg-generated test clip `tests/e2e/clip.webm` (synthetic test pattern).
