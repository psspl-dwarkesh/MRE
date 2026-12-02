# Overview video pipeline

Builds `public/overview.mp4` — the narrated walkthrough played by the docked **Overview** card
on portal pages (`src/components/OverviewVideo.tsx`) — plus its poster, captions and metadata:

| Output | Purpose |
|---|---|
| `public/overview.mp4` | H.264 1280×720 + AAC voice, faststart (streams immediately) |
| `public/overview-poster.jpg` | Poster frame shown before playback |
| `public/overview.vtt` | English captions, timed from the script |
| `public/overview.json` | `{ duration, minutes, scenes }` — the card's "N minutes" subtitle |

## Steps

1. **Script** — edit `script.mjs`. Each scene is a title `slide` or an `app` screen with
   narration (`vo`), optional caption text (`cc`) and scripted on-screen actions (`ops`).
2. **Voice** — `node scripts/video/tts.mjs [--only=id,id]` (Cartesia `sonic-2`, voice "Daniel";
   falls back to free edge-tts). Needs `CARTESIA_API_KEY` in `.env.local` (never commit it).
   The free Cartesia plan allows 2 concurrent requests, which the script respects.
3. **Footage** — serve a production build, then
   `node scripts/video/capture.mjs --base=http://localhost:3100 --concurrency=3 [--scenes=…]`.
   To build without disturbing a running dev server, use a separate dist dir:
   `NEXT_DIST_DIR=.next-video npm run build && NEXT_DIST_DIR=.next-video npx next start -p 3100`
   (afterwards, revert the `.next-video` entries Next adds to `tsconfig.json`).
4. **Assemble** — `node scripts/video/assemble.mjs` (fades, concat, lean web encode, captions, poster).

The ffmpeg binaries are intentionally not project dependencies (they would add a large download
to every CI run and deploy). Install them locally first:

```sh
npm i --no-save ffmpeg-static ffprobe-static
```

Intermediate files live in `.videobuild/` (git- and deploy-ignored).
