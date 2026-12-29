# JustEDIT Studio

JustEDIT Studio is the video editing module inside JustCup. It lives in `src/components/justedit/` and `src/lib/justedit/`, is opened from the "Video tahrirlash" tab in the studio, and reuses the existing TanStack Start app, admin session, Groq Whisper pipeline and Vercel Blob storage.

## Workspaces

- **Video editor (all users):** media import (video, image, audio), multitrack timeline with zoom, snapping, locking and frame stepping, split/trim/duplicate/delete, speed, reverse, freeze frame, crop, transforms, picture-in-picture, aspect ratios 9:16 / 16:9 / 1:1 / 4:5, undo/redo, autosave and browser recovery.
- **Subtitles:** Groq Whisper transcription, editable captions and word timings, karaoke and caption templates, SRT/VTT import and export, styling (font, size, colour, alignment, position, outline, shadow, background, gradient), caption render in preview and export.
- **Text Studio:** text layers with typography controls, gradients, strokes, shadows, backgrounds, entrance/exit/loop animations and saved presets.
- **Effects and transitions:** blur, sharpen, glow, distortion, RGB split, glitch, shake, zoom, colour correction, cinematic filters, plus fade, slide, wipe, zoom and glitch transitions between clips.
- **Audio Studio:** multiple audio tracks, waveforms (wavesurfer.js), trimming, volume, fade in/out, automation envelopes, beat detection and snapping, built-in sound effects, MP3 export through ffmpeg.wasm.
- **Motion Studio (admin only):** keyframes for transform properties, Bézier easing, graph editor, keyframe copy/paste, layer parenting, groups, blend modes, masks, nesting, 3D/camera transforms, vector shapes, particles, motion blur, advanced glow, displacement, chromatic aberration, reusable presets and compositions.
- **JustEDIT AI (admin only):** provider-independent assistant with Groq first and OpenAI/OpenRouter fallbacks on rate limits and failures. Mode A turns a brief into a real timeline through the same project model; Mode B operates admin tools with confirmation for destructive actions and an audit log.
- **AI video generation (admin only):** modular adapters for fal.ai and Replicate so generated clips can be imported into the media library and edited.
- **Projects and storage:** versioned JSON timeline stored in Vercel Blob with version history, signed uploads, export records, ownership checks, cleanup of temporary uploads and abandoned exports. Projects stay editable after reopening.
- **Export:** browser WebCodecs rendering with MP4 (H.264/AAC) and WebM (VP9/Opus), 720p / 1080p / 2K / 4K, 24 / 25 / 30 / 50 / 60 fps, progress, cancellation, error reporting and Vercel Blob export storage.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `GROQ_API_KEY` | Whisper transcription and primary JustEDIT AI provider |
| `OPENAI_API_KEY` / `OPENROUTER_API_KEY` | Optional AI fallback providers |
| `JUSTEDIT_AI_PROVIDER_ORDER` | Comma-separated provider priority (for example `groq,openai`) |
| `JUSTEDIT_AI_MODEL`, `JUSTEDIT_AI_VISION_MODEL` | Override the Groq text/vision models |
| `JUSTEDIT_OPENAI_MODEL`, `JUSTEDIT_OPENROUTER_MODEL` | Override fallback models |
| `FAL_KEY`, `REPLICATE_API_TOKEN` | Optional AI video generation providers |
| `JUSTEDIT_FAL_VIDEO_MODEL`, `JUSTEDIT_REPLICATE_VIDEO_MODEL` | Override the video generation models |
| `BLOB_READ_WRITE_TOKEN` | Existing Vercel Blob storage |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | Existing admin login and session signing |
| `TELEGRAM_BOT_TOKEN` | Existing bot; also verifies Telegram Mini App launch data on JustEDIT uploads |

## Deployment

1. Push to the repository's `main` branch (Vercel builds the existing TanStack Start project automatically).
2. Make sure the environment variables above are set in Vercel.
3. CI runs `bun install`, `bun run build`, `bun run test`, `bunx tsc --noEmit` and `bun run lint`.

## Known limitations

- Browser export uses WebCodecs, so very large 4K projects depend on device memory; lower the quality if a device runs out of memory.
- Remotion and ffmpeg.wasm are wired into preview/template and MP3 workflows; a server-side Remotion composition renderer or dedicated FFmpeg worker can be registered through `registerJustEditRenderAdapter` without changing the editor.
- Masking supports rectangle/ellipse; custom Bézier masks are not exposed in the UI yet.
- AI editing requires an authenticated admin session and a configured AI provider.
- The browser-side rate limiter is per server instance; a shared store can replace it for multi-region deployments.

## Tests

`bun run test` covers caption timing and SRT/VTT parsing, timeline splitting/trimming, keyframe easing and parenting, AI plan application, animation presets, audio layers, render settings, media validation, rate limiting, lyric timing history and remembered export settings.
