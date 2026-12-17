# Jim feedback video recorder

Produces 67 numbered before/after chapters, a combined comparison, separate before/after MP4 cuts, embedded chapters, WebVTT captions, and a local chapter-index player. The original cut used local Microsoft David narration. The revised Cedar / 1.5× cut uses the project's configured OpenAI speech API and preserves the original files.

The before application is the unmodified `c0cbd23` Git archive. The after application is the current source corresponding to deployment `56115e9e-2044-410a-a451-2463c70fa6c1`. Both run under minimal Vite servers that do **not** load the repository's API middleware. Every application API request is intercepted with synthetic recording fixtures. External requests are blocked except read-only Google font assets. No emails, Discord messages, or production writes occur.

Output: `.gstack/jim-video-20260905/deliverables/` (ignored, not committed). The raw footage, screenshots, per-segment verification and source manifest remain in the adjacent folders.

## Windows reproduction

Prerequisites: installed dependencies, headless Edge, Playwright's FFmpeg bundle, FFmpeg/FFprobe on PATH, and System.Speech.

1. Archive the before revision into `.gstack/jim-video-20260905/before-src` without modifying the active worktree.
2. `node scripts/feedback-video/record.mjs --prepare`
3. `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/feedback-video/narrate.ps1`
4. `node scripts/feedback-video/record.mjs`
5. `node scripts/feedback-video/assemble.mjs`
6. `node scripts/feedback-video/verify.mjs`

The recorder uses localhost ports 5208, 5209 and 5210, closes its servers on completion, and records headlessly at 1920×1080. The actual embedded application viewport is 1440×958; the surrounding feedback/provenance panel is clearly separated from the app. Cursor and focus outlines are recording annotations, not UI changes.

`VIDEO_ISSUES=J02,J05` restricts chapters, and `VIDEO_WORKERS=1` reduces capture concurrency. `--pilot` writes a separate pilot set. Successful full clips are cached so a failed run can resume. `assemble.mjs --available --segments-only` encodes completed clips while later chapters are still recording.

For a correction, regenerate the manifest, regenerate affected narration with `narrate.ps1 -Issues J26 -Force`, and record affected issues with `--force`. Existing successful WebMs are preserved as timestamped superseded takes. Assembly detects newer footage or narration. Do not run two recorders simultaneously: they use the same local ports.

Verification checks all 134 successful segment records, narration duration, source-diff consistency, codecs, resolution, frame rate and chapter counts. It then opens the local index in headless Edge and exercises the final chapter button and inline captions. Results are saved as `deliverables/verification.json`.

## Evidence boundaries

- Feedback is explicitly paraphrased, with source-message dates. Private message bodies, personal details and access codes are not displayed.
- Some requested behavior already exists in the pre-change baseline. Narration must label it as retained, not invent an earlier failure.
- UI footage uses isolated API responses. It is not evidence of a live production email verification or of backend permission enforcement; the separate implementation tests cover those behaviors.
- Coordination and personal correspondence are disposition chapters, not fabricated UI fixes.
- Application source is not patched to improve the demonstration. Record observed behavior and document discrepancies.

## Cedar / 1.5× / highlighted side-by-side revision

The updated package is `.gstack/jim-video-20260905/cedar-1.5x/deliverables/`. Open `side-by-side.html` for the primary comparison, with one chapter per issue, or `index.html` for the sequential version. Separate before/after cuts are retained in the same package.

1. `node scripts/feedback-video/neural.mjs` generates hash-cached speech using `gpt-4o-mini-tts-2025-12-15`, built-in voice `cedar`, and a conversational delivery prompt. Only prepared narration goes to OpenAI; no private message bodies or source URLs are sent. The key is loaded through the existing project environment loader and is never printed.
2. In PowerShell, set `$env:VIDEO_VARIANT='cedar-1.5x'`, then run `node scripts/feedback-video/assemble.mjs`. It replaces the old audio, speeds both video and speech by 1.5×, preserves pitch, corrects the narration provenance footer, and recalculates chapters/captions. Original files remain untouched.
3. `node scripts/feedback-video/record.mjs --highlights-only` runs the same synthetic interactions headlessly and measures semantic evidence regions in the unmodified app DOM. These do not overwrite original capture metadata or the original manifest.
4. `node scripts/feedback-video/side-by-side.mjs` crops out duplicate recording sidebars, places the actual app views together at 3040×1440, adds one shared issue/feedback header and separate behavior captions, and draws highlights after each action settles. Each source plays at 1.5×, then holds its final state while the paired narration finishes. It is not a pixel-diff heatmap, and highlights are clearly identified as annotations.
5. With `VIDEO_VARIANT` still set, run `node scripts/feedback-video/verify.mjs` to validate all revised masters and both HTML players, including caption cues, final chapter navigation, 134 highlight records and narration timing.

Speech API reference: https://developers.openai.com/api/docs/guides/text-to-speech

## Unlisted site hosting

`host.mjs` packages the revised side-by-side master as an HLS stream with 8-second fMP4 segments, using stream copy (no re-encoding). The existing Cloudflare Workers Static Assets deployment serves it; R2 is not enabled on this account and no new storage subscription is required. The largest segment is about 2.54 MB, below the 25 MiB per-asset limit.

The watch page uses a persisted, cryptographically random 192-bit URL token. It is absent from site navigation and has no-index/no-referrer headers, but **is not access-controlled**: anyone with the URL can view it. The media, generated page, and private URL manifest are ignored by Git.

Preparation on this workstation:

1. Keep the revised master, chapter JSON and VTT files in the deliverables folder above.
2. Obtain the pinned player with `npm.cmd pack hls.js@1.7.2 --pack-destination .gstack/video-hosting/vendor --silent`, then extract its archive into that vendor directory. The script expects `vendor/package/dist/hls.min.js`; it copies the license too. Playback makes no external CDN requests.
3. Run `node scripts/feedback-video/host.mjs`. The saved `.gstack/video-hosting/hosting.json` retains the URL token and media hash. Re-running preserves the link.
4. Run `npm.cmd run build`, then test with local Wrangler on port 5224 and `node scripts/feedback-video/verify-host.mjs`.
5. Deploy the normal Worker asset bundle, then run `node scripts/feedback-video/verify-host.mjs https://app.rockets.watch`.

**Future deployments must preserve `public/watch/`, or regenerate it before building.** A clean checkout alone does not include the hosted video. Retain the private hosting manifest and source deliverables in a secure backup to preserve the existing URL when rebuilding elsewhere. Do not publish the token in tracked documentation. No application API, database, secrets or account settings are changed by hosting preparation.

The anonymous headless check verifies all 153 segment URLs and no-index headers, playlist type, playback, 67 chapter buttons and caption cues, first/last seeking, chapter hash changes and refresh, and absence of third-party requests. Results and screenshots are saved privately under `.gstack/video-hosting/`.
