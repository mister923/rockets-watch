# ESRA OBS layouts — animated super-source scenes

Generates OBS scenes for animated multi-box layouts (full / PiP / side-by-side /
3-box) from your sources — a full-bleed **YouTube** live feed, **2 webcams** (Linux
V4L2), and a **VDO.Ninja** call-in — and animates the transitions **between** them.

This is standalone tooling. It talks to OBS over obs-websocket and does **not** touch
the ESRA app build (`src/`, Vite, Cloudflare).

## How it works (the one idea)

OBS can't natively animate a source from full-screen into a corner. Exeldro's **Move**
transition can: it matches sources **by name** across scenes and interpolates each
one's position/scale/crop when you switch scenes. So we use **one scene per layout**,
reuse the **same named sources** in each, and turn on Move. Switching scenes →
everything glides into its new spot.

`setup-layouts.mjs` builds those scenes for you (sources placed at exact coordinates),
so you never hand-position anything in OBS. Edit geometry in `layouts.config.mjs` and
re-run; it's idempotent.

## One-time setup (~3 min)

Your OBS: **32.1.1, native apt install** (so the steps below use the `.deb`).

1. **Install the Move plugin:**
   ```bash
   bash install-move.sh        # downloads the latest .deb, installs via sudo
   ```
   Then **restart OBS**.

2. **Add the Move transition** (obs-websocket can't create transitions, so this is the
   one manual click): in OBS, **Scene Transitions** dock → **+** → **Move** → name it
   `Move`, set **Duration ≈ 400 ms**, **Easing = In/Out**, **Easing Function = Cubic**
   (try Back/Elastic for playful), enable **Name number match**.

3. **Enable obs-websocket:** **Tools → WebSocket Server Settings** → check *Enable
   WebSocket server*. Note the **port** (default `4455`) and, if you set one, the
   **password**.

## Configure + run

1. Edit **`layouts.config.mjs`**:
   - `YT.videoId` — the YouTube live video id.
   - `VDO.room` / `VDO.password` / `VDO.guest1` — your VDO.Ninja room and the guest's
     stream id (get it from the director page: `https://vdo.ninja/?director=<room>` →
     each guest shows a **SOLO LINK**).
   - `CAMS.cam1` / `CAMS.cam2` — webcam device paths. The script prints the devices OBS
     actually sees on first run and warns if yours are wrong.
   - `LAYOUTS` — the box geometry. Add/edit scenes freely; each item is
     `{ source, box: [x,y,w,h] }` or `{ source, full: true }`.

2. Install deps once and preview the plan (no OBS needed):
   ```bash
   npm install
   npm run plan          # prints every layout + box, sends nothing
   ```

3. With OBS running, build the scenes:
   ```bash
   npm run setup
   # or, if you set a websocket password:
   OBS_WS_PASSWORD=yourpass npm run setup
   ```

Re-run `npm run setup` any time after editing the config — it updates scenes, source
settings (URLs/devices), transforms and z-order in place.

## Source settings baked in

- **YouTube** (`Background`): `…/embed/<id>?autoplay=1&mute=1&controls=0…`. `mute=1` is
  required for autoplay in OBS's Chromium. HLS embeds run several seconds behind live —
  your cams will be ahead; add an OBS **sync offset** on the cams if intercutting, or use
  the lower-latency `yt-dlp -g <url>` → **Media Source** route. Re-airing a third-party
  stream is a rights question; fine for your own/authorized feed.
- **VDO.Ninja** (`Call-in 1`): one browser source per guest, `&view=<id>&solo&cleanoutput`.
  "Control audio via OBS" is on; shutdown-when-hidden and refresh-on-active are **off**
  (a refresh would drop the WebRTC peer). To hear guests locally, set **Advanced Audio
  Properties → Audio Monitoring → Monitor and Output** on the source.
- **Webcams** (`v4l2_input`): one V4L2 node opens in one app at a time. For crisp 1080p,
  pick an MJPG mode in the source properties (raw YUYV caps fps over USB).

## Switching layouts live (no app changes)

Bind each `Layout — …` scene to any of:
- **OBS Hotkeys** — Settings → Hotkeys → "Switch to scene …".
- **Stream Deck** — official OBS plugin, one scene per key.
- **Bitfocus Companion** — add an *OBS WebSocket* connection → *Change Scene* action.
  Companion can also fire your existing ESRA graphics cues (`/api/cue`), so one surface
  drives both the layout and the overlay graphics.

## Designed components on top

Add your existing transparent overlay as the **top** browser source — it's already a
branded, cue-driven 1920×1080 broadcast overlay:
- OBS → add **Browser** source → `http://localhost:5173/overlay` (1920×1080), above the
  layout video. Trigger nameplates / lower-thirds for call-ins via the HTTP cue API you
  already have, e.g. `GET /api/cue?key=<button key>&type=TAKE_GRAPHIC&templateId=lower-third-team&...`
  (make the key on the `/companion` page).

Box frames/borders around each cam (rounded corners, shadows, name labels) are a
follow-on `frames.html` overlay — see the plan's Phase 2.

## Alternatives

- **Skip the manual transition click:** export a scene collection that carries the Move
  transition and import it (Scene Collection → Import). Trade-off: it bakes
  machine-specific device ids. The websocket script avoids that by reading real devices.
- **Morph in one scene (no scene switch):** use Move **Source filters** (`move_source_filter`)
  on a single "Stage" scene, triggered by hotkeys / `SetSourceFilterEnabled`. More filters
  to manage; good with Stream Deck / Streamer.bot.
