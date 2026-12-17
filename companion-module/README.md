# companion-module-rocket-broadcast

A native [Bitfocus Companion](https://bitfocus.io/companion) module for the
**Rocket Broadcast Graphics** package. Adds a proper Companion connection with
actions, feedbacks, variables and presets that drive the overlay through the cue
relay — far nicer than wiring Generic-HTTP buttons by hand.

## What it gives you

**Actions**
- **Take graphic to air** — pick a template, variant, target **layer**, and bind
  live event data (team / pad / flight / division / metric). Sends
  `RESOLVE_GRAPHIC`, so the controller resolves it against current event state at
  press time (always live-accurate). Includes an *auto-wipe overlapping bugs*
  toggle.
- **Update live graphic data**, **Animate out a layer**, **Clear a layer (or all)**,
  **Set overlay background**, **Toggle safe-area guides**,
  **Rocket intro / hold / launch out**, **Reset overlay**.

**Feedbacks** (button styling)
- **Layer is on air** — button lights up while a chosen layer is live.
- **Template is on air** — button lights up while a chosen template is live.

**Variables**
- `relay_status`, `live_layer_count`, `live_layers`, `primary_template`.

**Presets** — drag-ready buttons: control row (intro/hold/launch/clear/BG) plus a
"take" button per registered template, each pre-wired with the on-air feedback.

## How it connects

The module talks to the cue **relay** (built into the app's `npm run dev` /
`npm run preview` on port **5173**, or the standalone `npm run cue-server` on
**7777**):

- HTTP `GET /api/cue?cue=…` — inject cues (take / animate-out / clear / …).
- HTTP `GET /api/catalog` / `/api/state` — populate the template + team/pad/…
  dropdowns (the controller announces these; keep `/controller` open).
- WebSocket `/cues` — receive `GRAPHIC_REPORT` for live feedbacks/variables.

> Graphic takes send `RESOLVE_GRAPHIC`, which the **/controller** page resolves
> against live event data. Keep the controller open during a show.

## Install into Companion

1. In Companion, open **Settings → enable “Developer modules path”** and point it
   at the folder **containing** this module, or drop this `companion-module`
   folder into Companion's modules dev directory. (`npm install` here first so
   `node_modules` is present.)
2. Add a connection: **Rocket Broadcast Graphics**.
3. Set **Relay host** (e.g. `127.0.0.1`) and **Relay port** (`5173` for the Vite
   relay, `7777` for the standalone cue-server).
   For the live site use host `app.rockets.watch`, port `443`, and a **Button key**
   made on its `/companion` page by somebody with the Livestream role.
4. Add your Stream Deck XL as a surface, then drop in the module's **presets** or
   build buttons from its **actions** + **feedbacks**.

## Tests

```bash
npm install
npm test                  # unit: action/feedback/variable/preset definitions + callbacks
# integration (needs the dev server running + /controller and /overlay open):
RELAY_PORT=5173 npm run test:integration
```

The integration test drives the module's real API client end-to-end through the
relay (catalog/state endpoints, RESOLVE→take, multi-layer locking, animate-out,
GRAPHIC_REPORT feedback).
