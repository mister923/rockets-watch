# Rocket Broadcast Graphics

A premium, cinematic broadcast graphics package for a collegiate rocket
competition — built for the energy of the **International Rocket Engineering
Competition** (IREC / ESRA): the Olympics of college rocketry. Everything runs
in the browser, renders true-alpha transparent for OBS, and is cueable live from
an operator console, a hardware Stream Deck, or Bitfocus Companion.

```
npm install
npm run dev      # Vite + cue relay (WS /cues + HTTP /api/cue) on :5173
```

| Route | For | Purpose |
| --- | --- | --- |
| `/overlay` | OBS | Clean broadcast output. Transparent, no UI. Renders any registered template. |
| `/controller` | Graphics operator | Browse templates, bind live event data, preview, cue to air. |
| `/input` | Event staff | Teams, rockets, pads, queue, results, portal approvals. The source of truth. |
| `/team-portal` | Teams | Submit their own info + photos (reviewed before air). |
| `/companion` | Setup / operator | Virtual Stream Deck XL + Bitfocus Companion config export. |
| `/dev-preview` | Designers | Gallery of every template with sample data over test backgrounds. |
| `/control` | (legacy) | The original rocket-intro panel — model/orientation tuning. |

---

## Architecture — three separated concerns

The whole system is built around one separation, which is what keeps it sane
past 10+ graphics:

1. **Event state** (`src/eventData/`) — the actual competition: teams, rockets,
   pads, queue, flights/results, media, portal submissions. Mutated only through
   a typed **service layer** (`TeamService`, `RocketService`, `PadService`,
   `QueueService`, `LaunchService`, `MediaService`, `EventService`,
   `PortalService`); read reactively via `useEventState`. **Durable store: SQLite
   on the relay** (`server/db.mjs`, normalised per-entity tables + a REST API) —
   `EventStore` hydrates from it on boot and PUTs every change back, so all
   clients/machines share one system of record. `localStorage` is now just an
   offline cache for instant first paint, and the cue bus (`EVENT_STATE_SYNC`)
   carries realtime cross-client updates.

2. **Graphics control** (`/controller`) — broadcast operation: which template is
   selected, what records it's bound to, preview, and the live cue. The
   controller resolves event state → a self-contained cue payload.

3. **Overlay render** (`/overlay`) — only knows *which graphic is live, what data
   payload to render, and what animation phase to run*. It never touches the
   event store. That's what keeps it OBS-clean and lets a graphic be driven from
   anywhere.

```
/input  ──writes──▶  EventStore  ──reads──▶  /controller ──cue (self-contained)──▶  /overlay
  (staff)            (services)              (operator)        cue bus (BC + WS)      (OBS)
                                                  ▲
                          Companion / Stream Deck ─┘  (HTTP /api/cue → RESOLVE_GRAPHIC)
```

### Event database (SQLite)

The durable store is **SQLite on the relay** (`server/db.mjs`, via `better-sqlite3`)
— one table per entity (teams, rockets, pads, assignments, flights, media,
submissions, audit) with promoted query columns + a JSON `doc`, plus a `kv` table
for meta/range/version. The DB file is `server/data/event.db` (override with
`EVENT_DB_PATH`).

REST API (served by both the Vite relay and `npm run cue-server`):

```
GET  /api/db/state                 full EventState (redacted unless signed in as staff)
PATCH /api/db/state                apply field-level changes: { ops } or { batches: [{ id, ops }] }
GET  /api/db/changes?since=V       changes since version V, or { reset: true }
PUT  /api/db/state                 replace the snapshot, for scripts (needs If-Match: <version>)
GET  /api/db/:entity[/:id]         list / fetch (teams, rockets, pads, flights, …)
POST /api/db/:entity               upsert a row
PATCH /api/db/:entity/:id          shallow-merge a row
DELETE /api/db/:entity/:id         delete a row
```

`EventStore` downloads the state once, then sends each edit as field-level
changes and asks for other people's every 3 seconds. Edits the server has not
confirmed wait in localStorage and survive a closed tab or a lost connection.
The rules (diffing, permissions, redaction, change log) are in
`src/eventData/sync/`, shared by the client, the Worker and the relay; tests:
`npm run test:sync` and `scripts/test-event-browser.mjs`. On startup the
relay also primes the in-memory `/api/state` cache from SQLite, so the overlay
and the Companion module work immediately after a cold restart. Tests:
`npm run test:db` (round-trip, REST handlers, durability across a fresh process).

The first-run seed (`src/eventData/sampleData.ts`) is the **IREC 2026 published
team list** — 144 teams. Only the Vite dev server uses it, to fill an empty
database; a deployed event is never filled with sample teams.

## The graphics template system

Every graphic is a **registered template** (`src/graphics/registry/`). A
template declares metadata (`id`, `displayName`, `category`, `variants`,
`layoutModes`, `requiredData`, `defaultDurations`, `supportsTransparent/ChromaKey/Spatial`,
`thumbnail`), a `sampleData()`/`resolve(binding, state)` pair, and a `Render`
component. Register it in `src/templates/index.ts` and it appears in the
controller, the dev gallery, and the Companion action catalog automatically.

**→ Full guide: [`docs/ADD_A_TEMPLATE.md`](docs/ADD_A_TEMPLATE.md)**

### Templates included

| Category | Templates |
| --- | --- |
| Hero | **Rocket Intro (3D)** — the original whip-in/launch-out, now a template |
| Lineup | **Launch Lineup Board** — 3 variants: Broadcast Table · Spatial Drone Overlay · Launch Control Wall |
| Lower thirds | **Lower Third — Team ID** — full / compact / photo, left/right |
| Stats | **Half-Screen Rocket Stats** — rising altitude gauge, left/right |
| Bugs | **On Deck / Up Next**, **Recovery Status**, **World Clock / Time Bug** (sweeps local → PT → UTC → global cities) |
| Results | **Results Board** — full / compact / ticker |
| Pad | **Pad Status Card** — per-status treatments (ready/hold/scrubbed/loading/launched) |
| Profiles | **Team Profile Card** — photo-driven, full / split |
| Stingers | **Launch Stinger**, **Replay Stinger** |
| Comparison | **Altitude Comparison**, **Division Leaderboard**, **Record Watch** |
| Status | **Event / Range Status** — banner / bug / lower-third · **Weather Bug** (Temp↔Wind), **Weather 1/3 View**, **Weather Full Report** (live METAR + wind forecast) |
| Explainers | **Rocket Anatomy** (labeled SVG diagram), **Flight Timeline** (arc / bar) |

### Shared building blocks

- **Visual primitives** (`src/graphics/primitives/`): `BroadcastPanel`,
  `StatRow`, `StatChip`, `StatusBadge`, `AltitudeGauge`, `ImageFrame`,
  `TeamIdentityBlock`, `RocketIdentityBlock`, `PerspectiveFrame`, `Kicker`,
  `GlowEdge`, `ScanLine`, `LightSweep`, `DiagonalWipe`, `HudGrid`.
- **Animation primitives** (`src/graphics/animation/`): `slashIn`, `wipeIn/Out`,
  `rowCascadeIn/Out`, `statPunch`, `lightSweep`, `panelBuild/Collapse`,
  `imageReveal`, `statusPulse`, `spatialDrift`, `altitudeCountUp`, `numberFlip`,
  `impactFlash` + the `useGraphicTimeline(root, phase, builders)` lifecycle hook.
- **Design tokens** (`src/styles/broadcastTheme.css`, `graphicsBase.css`):
  team-color vars, glass panels, fonts, depth — one cohesive language.

The fake-3D **spatial / drone overlay** mode (`PerspectiveFrame`) is tasteful and
obviously broadcast-designed — CSS perspective, a receding grid plane, projected
shadow, opacity falloff and idle drift, with live controls in the controller. It
does not pretend to be AR-tracked.

### Composable layers — lock graphics on screen

The overlay isn't a single slot — it's a stack of independent **layers**
(`useLayerStack` + `GraphicLayers`). Each cue carries a `layer` (default
`primary`); taking to a layer replaces only that layer. So a clock, a weather
bug, a lower third and a range banner can all be **locked on screen at once**
while the `primary` slot cycles stat cards, lineups and stingers. The controller
exposes a **Layer** selector (auto-suggested per template — clock→`clock`,
weather→`weather`, bugs→`bug`, lower thirds→`lower`, …) and an **ON AIR LAYERS**
list with per-layer OUT / clear and a CLEAR ALL. `ANIMATE_OUT` / `UPDATE_LIVE_GRAPHIC`
/ `CLEAR_OVERLAY` all take an optional `layer`.

### Preview / Program

The controller is a real switcher: a **PREVIEW** pane (preflight — test and
replay animations safely, scoped to the chosen layer) and a **PROGRAM** pane
that mirrors exactly what the overlay/OBS is showing (the full composited layer
stack). **TAKE TO AIR** bridges preview → program.

### Live data — clock + weather

The World Clock bug and the three weather graphics are **live**. Weather pulls
**METAR** (NOAA Aviation Weather, default station `KPEQ` Pecos — closest to
Saragosa, TX) and a **wind forecast** (Open-Meteo) through the relay proxy at
`/api/weather/metar` and `/api/weather/forecast` (60s server cache, CORS). They
poll on their own and fall back to sample readings offline, so they always
render. Tune station/coords via the cue payload (`src/weather/`).

## OpenRocket (.ork) pipeline

Teams upload their **OpenRocket `.ork`** design in the team portal (required).
`src/ork/` parses it (isomorphic — browser + Node, via `fflate` + `fast-xml-parser`)
and extracts a normalised model:

- **Rocket** — full component tree with absolute axial positions (skin / fin /
  internal), geometry (nose shape, radii, lengths, fins), materials, the chosen
  **motor** (designation, class, impulse, burn time, prop mass), **recovery**
  devices, and derived length / diameter / mass.
- **Flight** — the primary simulation (matched to the default motor config):
  summary (apogee, max V/Mach/accel, time-to-apogee, flight time), a broadcast
  **event timeline** (ignition → burnout → apogee → drogue → main → touchdown),
  and a downsampled **trajectory** for the live timer / altitude curves.

`extractOrk(bytes)` → `OrkExtract`; `toRocketFields()` maps it onto the Rocket
record (so the existing stat cards / lower thirds light up) and stashes the full
extract on `rocket.ork` for the 3D + flight graphics. On portal approval the
extract is attached to the team's rocket. Tested against three real IREC files:
`npm run test:ork` (66 assertions).

### OpenRocket-driven graphics (Three.js, broadcast-lit)

`src/graphics3d/` builds the rocket from the real geometry (`buildRocketModel`)
under a studio lighting rig (`RocketStage3D`). Templates:

- **Rocket Cutaway (3D Section)** — the body tube peels away (clipping plane) to
  reveal the real internals, with tracked annotation labels + sim apogee.
- **Rocket Exploded View** — the real parts slide apart along the axis, labelled.
- **Rocket Launch (Real Geometry)** — hero ignition + liftoff of the team's
  actual rocket.
- **Planned Flight Timeline** (1/3 page) — altitude curve + event nodes from the
  sim.
- **Live Flight Timer** — SpaceX-style MET clock with event callouts
  (ENGINE BURNOUT, APOGEE, MAIN DEPLOY…) + live altitude/velocity off the
  trajectory.

(Cloudflare D1 hosting of the portal + raw-file storage is supported by the
Worker deployment path.)

## Cue system

Typed protocol in `src/cue/cueTypes.ts`. Generic graphics commands:
`PREVIEW_GRAPHIC · TAKE_GRAPHIC · UPDATE_LIVE_GRAPHIC · ANIMATE_OUT ·
CLEAR_OVERLAY · RESET_OVERLAY · RESOLVE_GRAPHIC` (all carry an optional `layer`),
plus output toggles
(`SET_BACKGROUND_MODE · SET_PERFORMANCE_MODE · TOGGLE_SAFE_GUIDES`) and the
original rocket-intro commands (still work). The overlay reports
`GRAPHIC_REPORT` telemetry back.

Two transports run together, de-duplicated by message id:
1. **BroadcastChannel** — instant, same-browser tabs (dev, controller↔overlay).
2. **WebSocket relay** — cross-process, required for OBS Browser Sources. Built
   into Vite dev/preview at `ws://<host>/cues`; standalone `npm run cue-server`
   (port 7777) for production.

`RESOLVE_GRAPHIC` is the stateless-trigger path: a hardware Stream Deck (which
has no event state) sends a *binding* over HTTP; the controller resolves it
against current event data at trigger time and emits the concrete
`TAKE_GRAPHIC`. Keep `/controller` open and hardware buttons stay live-accurate.

## Companion / Stream Deck XL

There are two ways to drive this from Bitfocus Companion:

**1. Native module (recommended) — [`companion-module/`](companion-module/README.md).**
A real Companion connection (`@companion-module/base`) with **Actions** (Take
graphic w/ template + variant + layer + team/pad/flight/division dropdowns,
Animate Out, Clear, Update Live, background, safe guides, rocket intro/hold/
launch), **Feedbacks** (a key lights up while its layer/template is on air),
**Variables** (`live_layers`, `relay_status`, …) and **Presets** (drag-ready
buttons incl. a take button per template). It reads the relay's `/api/catalog` +
`/api/state` to populate dropdowns and listens to `GRAPHIC_REPORT` over WS for
feedback. Tested: `npm test` (definitions) + `npm run test:integration` (live
round-trip through the relay). Install via Companion's developer-modules path.

**2. Virtual deck + Generic HTTP.**
`/companion` is a working **virtual Stream Deck XL** (8×4) you can fire with zero
hardware, plus a setup helper that exports per-button `GET /api/cue` URLs for
Companion's Generic-HTTP module. Assign any action (control cues + one
take-action per template) to a key; the layout persists in `localStorage`.

The cue relay exposes **`GET|POST /api/cue`** (in the Vite plugin *and* the
standalone `cue-server`). Trigger formats:

```
GET /api/cue?cue=<url-encoded CueMessage JSON>          # what /companion exports
GET /api/cue?type=ANIMATE_OUT
GET /api/cue?type=RESOLVE_GRAPHIC&templateId=lower-third-team&teamId=team-astra
```

To wire a real **Bitfocus Companion** + Stream Deck:
1. Install Companion, add the Stream Deck XL as a surface.
2. Add a **Generic HTTP** connection.
3. For each key, create a key-down → **HTTP GET** action using the URL the
   `/companion` page generates per button (one click copies them all, or the
   whole config blob).
4. Graphic-take buttons send `RESOLVE_GRAPHIC` — keep `/controller` open so it
   resolves against live event data.

## Team portal + moderation

`/team-portal` lets teams submit identity, rocket specs, colors, social, members,
a free-form note, and upload team/rocket/logo photos (validated for type/size,
stored as data URLs). Nothing goes live automatically — submissions are marked
**pending** and reviewed in `/input` → SUBMISSIONS, where staff approve (merges
into Team/Rocket/Media records), request changes, or reject. Uploaded images stay
**unapproved for broadcast** until staff approve each one; templates show a
stylized placeholder card when an approved image is missing, so broken/unapproved
media never reaches air.

## OBS setup

1. `npm run dev` (or `npm run build && npm run preview`).
2. OBS → Sources → **Browser** → URL `http://localhost:5173/overlay`, **1920×1080**.
   OBS composites the page's real alpha — no key filter needed.
3. Open `http://localhost:5173/controller` for the operator. The **WS** pill
   should read CONNECTED.
4. Alpha trouble on an odd driver? Set overlay background to *chroma-green* on
   the controller and add a Chroma Key filter.
5. No OBS? `/dev-preview` previews every template over checker / dark / field /
   bars / chroma backgrounds.

## Rocket models, performance, slow-mo

Unchanged from Phase 1: drop `.glb`/`.gltf` into `public/models/` and reference
via a rocket's `modelUrl` (or upload on `/control`); models auto-fit and fall
back to the built-in placeholder. `SET_PERFORMANCE_MODE` trims particle/DPR
budgets (`src/graphics/PerformanceSettings.ts`). Append `?speed=0.25` to any page
to slow every GSAP timeline for motion review.

## Scripts

| | |
| --- | --- |
| `npm run dev` | Vite dev server + cue relay (WS `/cues` + HTTP `/api/cue`), port 5173 |
| `npm run build` | typecheck + production build to `dist/` |
| `npm run preview` | serve `dist/` + cue relay |
| `npm run cue-server` | standalone WS + HTTP cue relay (port 7777) for non-Vite deploys |
| `npm run typecheck` | TypeScript only |
| `npm run cf:deploy` | build SPA + deploy the Cloudflare Worker (see [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md)) |

## Cloudflare deployment

The whole tool deploys as one Cloudflare Worker (static SPA + API + WebSocket
relay) backed by **D1** (event DB + uploaded `.ork`/images) and a **Durable
Object** (cue relay). The dev Node relay mirrors the same
`/api/db · /api/files · /api/weather · /api/cue · /cues` contract, so the client
is identical in dev and prod. Full runbook: **[docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md)**.

## Source map

```
src/
  routes/      OverlayStage (graphics host) · Overlay/Controller/Input/TeamPortal/DevPreview/Companion pages
  graphics/
    registry/  graphicTypes · graphicRegistry
    primitives/ Panels · Stats · Identity · Spatial · statusStyles
    animation/ animationPrimitives · useGraphicTimeline
    useLayerStack · GraphicLayers · LayerStage · PreviewStage · binding · StageContext · format
  weather/     types · weatherService · useWeather · WindCompass · templateData
    (Phase 1 3D engine: RocketScene + AnimationController + particle systems)
  templates/   one folder per graphic (+ index.ts barrel) — see docs/ADD_A_TEMPLATE.md
  eventData/   types · EventStore · selectors · services · sampleData · useEventState
  cue/         cueTypes · CueBus (composite) · BroadcastChannel + WebSocket transports
  companion/   actions (catalog · cue-URL builder · Companion export)
  styles/      base · broadcastTheme · graphicsBase · overlay · panels · controller · input · teamPortal · devPreview · companion
server/        cue-server.mjs (standalone relay) · cueHttp.mjs (shared HTTP→cue)
docs/          ADD_A_TEMPLATE.md
```
