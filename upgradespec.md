
You are an expert broadcast graphics engineer, front-end architect, real-time graphics programmer, event-production systems designer, and motion designer.

We already have an initial browser-based broadcast graphics tool for a college rocket competition. The current tool works well and includes:

- A viewer/overlay output.
- A controller.
- A 3D rocket intro animation.
- Cueable graphics behavior.
- Browser-based rendering suitable for OBS or similar broadcast workflows.

Now we need to expand the tool into a larger broadcast graphics package with multiple reusable graphics templates.

The event should feel like the Olympics / World Cup / Super Bowl of college rocket competitions. The graphics package should feel premium, cinematic, data-driven, and broadcast-ready.

The goal is not just to add a few panels. The goal is to build a graphics system that can support many different overlay types during a live rocket competition.

====================================================================
PRIMARY PHASE 2 GOAL
====================================================================

Expand the existing tool into a modular broadcast graphics system.

The system should support:

1. Multiple cueable graphics templates.
2. A shared event database/state model.
3. A separate input/state-management tool for event staff.
4. A controller for production operators.
5. A viewer/overlay output for OBS.
6. Team-uploaded images and metadata.
7. Launch pad lineup graphics.
8. Lower thirds.
9. Half-screen rocket stat cards.
10. Queue/status graphics.
11. Already-launched/results graphics.
12. Future graphics templates without major refactoring.

The current rocket-intro graphic should remain available as one template in the larger graphics system.

Do not hard-code each graphic as a standalone feature.

Build a reusable architecture.

====================================================================
CORE ARCHITECTURE REQUIREMENT
====================================================================

Create a graphics template system.

Each graphic should be registered in a central template registry.

Each template should define:

- id
- displayName
- category
- supported aspect/layout modes
- required data fields
- optional data fields
- default animation timings
- preview thumbnail or preview metadata if feasible
- render component
- intro animation
- hold/loop behavior
- outro animation
- reset behavior

Example template registry shape:

{
  id: "launch-lineup-board",
  displayName: "Launch Lineup Board",
  category: "lineup",
  description: "Shows pad assignments, on-deck teams, queue, and launched teams.",
  requiredData: ["pads", "queue"],
  defaultDuration: "hold",
  supportsTransparent: true,
  supportsChromaKey: true
}

Graphics should be cueable from the existing controller.

The operator should be able to:

- Select a graphic template.
- Select the data source or team/pad/launch record for that template.
- Preview the graphic.
- Cue it live.
- Take it out.
- Reset it.
- Update its data while live if appropriate.

====================================================================
APPLICATION SECTIONS / ROUTES
====================================================================

Keep or adapt the existing routes, but add a broader app structure.

Required routes:

--------------------------------------------------------------------
1. /overlay
--------------------------------------------------------------------

The clean broadcast output.

This should render the live selected/cued graphic.

Requirements:

- Transparent background by default.
- Chroma-key fallback.
- No visible controls.
- No scrollbars.
- No page margins.
- 1920x1080 design target.
- Safe-area support.
- Can render any registered graphics template.
- Can transition cleanly between graphics.
- Can reset to empty.

--------------------------------------------------------------------
2. /controller
--------------------------------------------------------------------

The production control page.

This is for the broadcast graphics operator.

It should allow:

- Select graphic template.
- Select team.
- Select pad.
- Select launch/flight record.
- Preview graphic.
- Cue graphic live.
- Animate in.
- Animate out.
- Clear graphic.
- Trigger template-specific actions.
- Toggle background mode.
- Toggle safe guides.
- See current live graphic.
- See current event state.
- See currently assigned pads.
- See queue status.

The controller should be fast and operator-friendly.

--------------------------------------------------------------------
3. /input
--------------------------------------------------------------------

The event-state input tool.

This is for staff managing what is actually happening at the competition.

This is separate from the graphics controller.

The input tool should manage:

- Teams.
- Rockets.
- Pad assignments.
- Launch queue.
- On-deck status.
- Waiting-for-pad status.
- Already-launched status.
- Scrubbed/hold status.
- Flight results.
- Team metadata.
- Rocket metadata.
- Uploaded team images.
- Uploaded rocket images.
- Manual corrections.

The input tool does not need to look flashy. It needs to be reliable, clear, and hard to mess up during a live event.

--------------------------------------------------------------------
4. /team-portal
--------------------------------------------------------------------

A portal where teams can submit or update their own broadcast information.

Teams should be able to upload:

- Team photo.
- Rocket photo.
- University/school logo if allowed.
- Team name.
- University name.
- Rocket name.
- Team number.
- Competition category/division.
- Expected altitude.
- Motor type/class.
- Rocket stats.
- Fun facts or short description.
- Social handles if desired.
- Team members if desired.

Important:

Team-submitted content should not automatically go live.

Add a review/approval workflow so event staff can approve, edit, crop, or reject content before it appears in broadcast graphics.

--------------------------------------------------------------------
5. /dev-preview
--------------------------------------------------------------------

A testing page.

Should allow developers/designers to preview graphics with fake backgrounds:

- drone shot style
- launch field
- checkerboard transparency
- dark gradient
- chroma-key background
- test bars

Should allow previewing all templates with sample data.

====================================================================
DATA MODEL
====================================================================

Design a shared event data model.

Use the existing storage/database if the project already has one. If not, create a clean local-first implementation that can later be swapped to a real database.

The data model should support at least:

--------------------------------------------------------------------
Team
--------------------------------------------------------------------

{
  id: string,
  teamNumber: string,
  teamName: string,
  universityName: string,
  city?: string,
  state?: string,
  country?: string,
  division?: string,
  category?: string,
  primaryColor?: string,
  secondaryColor?: string,
  accentColor?: string,
  teamPhotoUrl?: string,
  logoUrl?: string,
  approvedForBroadcast: boolean
}

--------------------------------------------------------------------
Rocket
--------------------------------------------------------------------

{
  id: string,
  teamId: string,
  rocketName: string,
  modelUrl?: string,
  rocketPhotoUrl?: string,
  expectedAltitude: string,
  motorClass?: string,
  motorType?: string,
  length?: string,
  diameter?: string,
  weight?: string,
  propellantMass?: string,
  recoverySystem?: string,
  avionics?: string,
  payload?: string,
  staging?: string,
  notes?: string,
  approvedForBroadcast: boolean
}

--------------------------------------------------------------------
LaunchPad
--------------------------------------------------------------------

{
  id: string,
  label: "A" | "B" | "C" | "D" | string,
  displayName: string,
  status: "open" | "assigned" | "loading" | "ready" | "hold" | "launched" | "scrubbed",
  currentTeamId?: string,
  currentRocketId?: string,
  currentLaunchId?: string
}

--------------------------------------------------------------------
LaunchAssignment
--------------------------------------------------------------------

{
  id: string,
  padId: string,
  teamId: string,
  rocketId: string,
  status: "waiting" | "queued" | "on_deck" | "assigned_to_pad" | "loading" | "ready" | "hold" | "launched" | "scrubbed" | "complete",
  queuePosition?: number,
  scheduledTime?: string,
  updatedAt: string
}

--------------------------------------------------------------------
LaunchAttempt / Flight
--------------------------------------------------------------------

{
  id: string,
  teamId: string,
  rocketId: string,
  padId?: string,
  launchTime?: string,
  status: "pending" | "ready" | "hold" | "launched" | "recovered" | "scrubbed" | "failed" | "complete",
  expectedAltitude?: string,
  actualAltitude?: string,
  officialAltitude?: string,
  resultNotes?: string,
  recoveryStatus?: string,
  score?: string,
  videoReplayUrl?: string
}

--------------------------------------------------------------------
MediaAsset
--------------------------------------------------------------------

{
  id: string,
  ownerType: "team" | "rocket" | "event",
  ownerId: string,
  type: "team_photo" | "rocket_photo" | "logo" | "background" | "other",
  url: string,
  thumbnailUrl?: string,
  approvedForBroadcast: boolean,
  uploadedAt: string,
  uploadedBy?: string,
  crop?: {
    x: number,
    y: number,
    width: number,
    height: number
  }
}

====================================================================
STATE MANAGEMENT
====================================================================

The input tool should be the source of truth for event state.

The controller should consume that state and use it to populate graphics.

The overlay should only care about:

- which graphic is live
- what data payload it should render
- what animation command it should execute

Keep these concepts separate:

1. Event state
Actual competition data:
- teams
- rockets
- pads
- queue
- launched teams
- results

2. Graphics control state
Broadcast operation:
- selected graphic
- previewed graphic
- live graphic
- animation state
- background mode
- safe-area mode

3. Overlay render state
What is currently visible on the OBS output.

====================================================================
GRAPHICS TEMPLATE 1: LAUNCH LINEUP BOARD
====================================================================

Create a graphic called:

Launch Lineup Board

Purpose:

Show the current launch lineup, including pads, teams assigned to pads, teams on deck, teams waiting in queue, and teams already launched.

This should be useful during live coverage when the announcers are setting up what is coming next.

Data to show:

- Pad A
- Pad B
- Pad C
- Pad D
- Current team assigned to each pad
- Team number
- University
- Rocket name
- Target altitude
- Status
- On-deck team
- Waiting/queue teams
- Already launched teams

Possible statuses:

- OPEN
- ASSIGNED
- LOADING
- READY
- HOLD
- ON DECK
- WAITING
- LAUNCHED
- SCRUBBED
- COMPLETE

Design direction:

This should not look like a boring table.

Make it feel like a premium broadcast tactical board / launch control interface / sports lineup card.

Use:

- angled panels
- perspective transforms
- animated row reveals
- glowing status chips
- moving grid lines
- pad labels as large visual anchors
- team color accents
- thin technical dividers
- launch-field-inspired coordinate lines
- subtle depth and parallax
- high-contrast typography
- animated scanning highlights
- status pulses for READY / HOLD / LAUNCHED

Create at least 3 visual variants:

--------------------------------------------------------------------
Variant A: Broadcast Lineup Table
--------------------------------------------------------------------

A high-energy table-style graphic.

- Mostly front-facing.
- Fast animated row reveals.
- Diagonal header.
- Large “LAUNCH LINEUP” title.
- Pads as columns or rows.
- Queue and launched sections below.
- Good for normal camera shots.

--------------------------------------------------------------------
Variant B: Spatial Drone Overlay
--------------------------------------------------------------------

A fake 3D/perspective layout designed to feel like it is floating over a drone shot.

Important:
We will not have real camera tracking data.

So fake the spatial effect using:

- CSS 3D transforms
- perspective
- rotated panels
- skewed grid
- shadow and depth
- parallax movement
- slight anchor-point drift
- optional horizon/field grid overlay
- transparent edges
- glow falloff

The goal is not perfect AR tracking.
The goal is to make the graphic feel spatial and dimensional over live footage.

Include controls for:

- perspective strength
- rotation angle
- tilt angle
- scale
- screen anchor
- opacity
- grid intensity

--------------------------------------------------------------------
Variant C: Launch Control Wall
--------------------------------------------------------------------

A more cinematic mission-control style graphic.

- Dark glass panels.
- Pad cards.
- Queue stack.
- Animated status lights.
- Scanning bars.
- Technical telemetry-style typography.
- More atmospheric and dramatic.

Animation sequence:

1. Title slams in:
   “LAUNCH LINEUP”

2. Pad cards build on:
   A / B / C / D

3. Team assignments reveal one by one.

4. Queue stack slides in.

5. Launched/completed section appears.

6. Graphic holds with subtle motion:
   - status pulses
   - scanning lines
   - ambient glows
   - subtle background grid movement

7. Outro:
   - diagonal wipe
   - rows collapse
   - title streak exits
   - return to transparent

====================================================================
GRAPHICS TEMPLATE 2: LOWER THIRD - TEAM ID
====================================================================

Create a lower-third graphic for identifying a team currently on camera.

Fields:

- Team number
- University name
- Team name
- Rocket name
- Category/division
- Expected altitude

Example:

#042
WESTERN TECH ROCKETRY
TEAM ASTRA

AEGIS Mk II
10,000 FT TARGET ALTITUDE
M-CLASS / COLLEGIATE HIGH-POWER

Design requirements:

- Several layout versions.
- Compact version.
- Full-width version.
- Left-anchored version.
- Right-anchored version.
- Image version with team photo or rocket photo.
- No-photo version.

Motion:

- Fast slash-in.
- Text mask reveal.
- Numeric punch for team number.
- Light sweep across university/team name.
- Team-color edge accents.
- Subtle animated hold.
- Clean wipe-out.

This should be usable frequently during the broadcast.

It must be readable over live camera footage.

Include backdrop/shadow/glass layers so it remains readable over bright outdoor shots.

====================================================================
GRAPHICS TEMPLATE 3: HALF-SCREEN ROCKET STATS
====================================================================

Create a half-screen or side-panel graphic showing detailed rocket information.

Purpose:

Let announcers talk through the “nerd details” of a high-powered rocket while still keeping the camera view visible.

Layout:

- Occupies approximately 40-55% of the screen width.
- Can appear left or right.
- Does not cover the full screen.
- Leaves camera view visible.
- Has optional rocket/team image.
- Has multiple stat rows/cards.

Fields:

- Team name
- University
- Rocket name
- Category/division
- Expected altitude
- Motor class/type
- Length
- Diameter
- Weight/mass
- Recovery system
- Avionics
- Payload
- Propellant mass
- Staging
- Notes/fun fact

Design direction:

- Premium technical stat card.
- Aerospace telemetry feel.
- Sports-broadcast polish.
- Layered glass/metal panels.
- Animated measurement ticks.
- Vertical altitude gauge.
- Small diagram/photo slot.
- Data rows reveal in sequence.
- Important values get bigger treatment.

Motion:

1. Edge streak enters.
2. Main half-panel slides in.
3. Rocket/team image reveals.
4. Title locks in.
5. Stat rows animate in one by one.
6. Altitude gauge rises to expected altitude.
7. Hold with subtle scan/glow.
8. Wipe out.

Create left-side and right-side variants.

====================================================================
GRAPHICS TEMPLATE 4: ON DECK / UP NEXT BUG
====================================================================

Create a small persistent corner or lower-side bug showing who is next.

Fields:

- “ON DECK”
- Team number
- Team name
- University
- Pad assignment if known
- Expected altitude
- Rocket name

Also support:

- “UP NEXT”
- “WAITING FOR PAD”
- “AT PAD”
- “READY TO LAUNCH”

Design:

- Compact.
- Readable.
- High-energy.
- Does not block the main camera view.
- Can remain on screen for longer periods.
- Has subtle pulsing status.
- Can update from one team to another with a slick transition.

Motion:

- Small slam-in.
- Data flip/update animation.
- Status pulse.
- Wipe-out.

====================================================================
GRAPHICS TEMPLATE 5: ALREADY LAUNCHED / RESULTS BOARD
====================================================================

Create a graphic showing teams that have already launched.

Fields:

- Team number
- Team name
- University
- Rocket name
- Expected altitude
- Actual altitude if available
- Launch status
- Recovery status
- Official result/status

Statuses:

- LAUNCHED
- RECOVERED
- COMPLETE
- SCRUBBED
- DNF
- PENDING RESULT

Design:

- Premium scoreboard / results board.
- Should feel like Olympic heats or motorsports timing graphics.
- Rows animate in.
- Actual altitude gets emphasized.
- Recovery/complete status gets a visual badge.
- Scrubbed/hold states should be clear but not ugly.

Variants:

- Full board.
- Compact side board.
- Ticker-style version.

====================================================================
GRAPHICS TEMPLATE 6: PAD STATUS CARD
====================================================================

Create a single-pad feature card.

Purpose:

When coverage focuses on Pad A/B/C/D, show what is happening there.

Fields:

- Pad label
- Current status
- Team number
- Team name
- University
- Rocket name
- Target altitude
- Motor class
- Queue/on-deck context

Design:

- Large pad letter.
- Strong status indicator.
- Team-color accents.
- Can be placed left, right, or lower third.
- Should feel like a launch-control graphic.

Statuses should have distinct visual treatments:

- READY: pulsing green/blue glow
- HOLD: amber caution pulse
- SCRUBBED: red/gray treatment
- LOADING: animated progress/scan
- LAUNCHED: ignition streak/exited state
- OPEN: subdued empty state

====================================================================
GRAPHICS TEMPLATE 7: FULL TEAM PROFILE CARD
====================================================================

Create a profile-card graphic for deeper storytelling.

Fields:

- Team photo
- Rocket photo
- Team number
- Team name
- University
- Location
- Rocket name
- Category
- Expected altitude
- Fun fact
- Key team members if available

Design:

- Half-screen or 2/3-screen.
- Photo-driven.
- Premium sports athlete profile style.
- Team colors.
- Image crop/mask.
- Big typography.
- Animated stat chips.

This is useful for pre-launch packages, interviews, or downtime.

====================================================================
GRAPHICS TEMPLATE 8: LAUNCH MOMENT STINGER
====================================================================

Create a very short transition/stinger graphic for moments right before a launch.

Possible text:

- “PAD A”
- “READY TO LAUNCH”
- “TEAM ASTRA”
- “10,000 FT TARGET”

Design:

- Very fast.
- Aggressive.
- Flame/smoke/streaks.
- Could be used as a transition into the live pad shot.
- Should last roughly 700-1500 ms.
- Should not cover the shot for too long.

====================================================================
GRAPHICS TEMPLATE 9: ALTITUDE COMPARISON
====================================================================

Create a graphic comparing expected or achieved altitudes.

Use cases:

- Compare current team to previous launches.
- Show leaderboard of target altitude.
- Show achieved altitude ranking if actual data is available.
- Show expected vs actual.

Design:

- Sports ranking board.
- Vertical altitude scale.
- Animated bars.
- Rocket icons.
- Large numeric altitude readouts.
- Team color accents.

Fields:

- team
- university
- expectedAltitude
- actualAltitude
- rank
- category/division

====================================================================
GRAPHICS TEMPLATE 10: EVENT STATUS / RANGE STATUS
====================================================================

Create a utility graphic for event operations.

Possible states:

- RANGE OPEN
- RANGE HOLD
- LOADING PAD
- RECOVERY IN PROGRESS
- WIND CHECK
- WEATHER HOLD
- NEXT LAUNCH
- LUNCH BREAK
- AWARDS SOON

Design:

- Broadcast alert style.
- Clean but premium.
- Can be lower-third, bug, or full-width banner.
- Strong color language for status.
- Clear readability.

====================================================================
TEAM PORTAL REQUIREMENTS
====================================================================

Build a team upload/submission portal.

The team portal should allow a team to submit:

- Team number.
- Team name.
- University name.
- Rocket name.
- Expected altitude.
- Motor class/type.
- Rocket category/division.
- Rocket dimensions.
- Recovery system.
- Avionics.
- Payload.
- Team photo.
- Rocket photo.
- Logo if permitted.
- Fun fact.
- Short team bio.
- Contact person if needed.

Important moderation workflow:

- Submitted content should be marked “pending review.”
- Event staff can approve, reject, or edit submissions.
- Only approved content should be available for broadcast graphics.
- Images should support crop/position metadata.
- Validate file size and file type.
- Provide placeholders for missing images.
- Avoid allowing unapproved or broken images into live graphics.

Image handling:

- Generate thumbnails if possible.
- Allow basic crop/framing.
- Store original and display version if feasible.
- Make sure images look good inside masks and panels.
- If an image is missing, use a stylized placeholder card.

====================================================================
INPUT TOOL REQUIREMENTS
====================================================================

Build an input tool for event staff to manage operational state.

The input tool should support:

1. Team management
- Create/edit teams.
- Approve team portal submissions.
- Assign team colors.
- Attach photos/logos.
- Mark team active/inactive.

2. Rocket management
- Create/edit rockets.
- Assign rocket to team.
- Edit rocket stats.
- Attach rocket photo or 3D model.

3. Pad management
- Create/edit pads.
- Assign team/rocket to pad.
- Change pad status.
- Clear pad.
- Mark pad ready.
- Mark pad hold.
- Mark pad launched.
- Mark pad scrubbed.

4. Queue management
- Add team to queue.
- Reorder queue.
- Move team to on deck.
- Move team to pad.
- Mark waiting for pad.
- Mark launched.
- Mark scrubbed.
- Mark complete.

5. Results management
- Enter actual altitude.
- Enter recovery status.
- Enter official result.
- Add notes.
- Mark launch complete.

6. Audit/history
- Track state changes if feasible.
- Show who changed what and when if authentication exists.

The input tool should prioritize speed and correctness.

Use confirmation dialogs for destructive actions like clearing a pad or marking scrubbed.

====================================================================
CONTROLLER REQUIREMENTS
====================================================================

The graphics controller should not be the same thing as the input tool.

The controller is for broadcast operation.

It should support:

- Browse all available graphics templates.
- See a preview of selected graphic with current data.
- Select team/pad/queue/result data to bind to a graphic.
- Cue selected graphic to overlay.
- Animate in.
- Animate out.
- Clear overlay.
- Update live data.
- Trigger template variants.
- Select left/right/full/compact layout where supported.
- Select spatial/drone/table variant for lineup board.
- Toggle safe area.
- Toggle dev background.
- Toggle performance mode.
- See live overlay state.

Suggested controller layout:

- Left column: graphics templates.
- Middle: data selection and template options.
- Right: preview and cue buttons.
- Bottom or top: current live status.

====================================================================
SPATIAL / DRONE-SHOT OVERLAY MODE
====================================================================

Create a general “spatial overlay” visual mode that can be used by lineup graphics or pad status graphics.

This is not true AR tracking.

We do not have camera position or lens data.

Instead, fake the effect tastefully.

The goal:

Make the graphic feel like a semi-3D tactical broadcast overlay floating above a drone shot or launch field view.

Techniques:

- CSS perspective.
- 3D transforms.
- skew.
- rotateX / rotateY.
- parallax layers.
- fake shadow projected onto the footage.
- semi-transparent grid plane.
- animated coordinate ticks.
- depth blur or opacity falloff.
- horizon-line inspired layout.
- slight drift.
- vanishing-point composition.
- diagonal perspective panels.
- labels that feel anchored but do not require exact tracking.

Controls:

- perspective amount
- tilt angle
- rotation angle
- anchor position
- scale
- opacity
- grid intensity
- panel depth
- shadow intensity

Important:

Do not make it look like a broken AR overlay.
It should be stylized and obviously broadcast-designed, not pretending to be perfectly tracked.

====================================================================
VISUAL SYSTEM REQUIREMENTS
====================================================================

All graphics should share a cohesive design language.

Create reusable visual primitives:

- BroadcastPanel
- StatRow
- StatChip
- StatusBadge
- TeamIdentityBlock
- RocketIdentityBlock
- ImageFrame
- DiagonalWipe
- LightSweep
- GlowEdge
- ScanLine
- AltitudeGauge
- PadCard
- QueueRow
- ResultRow
- PerspectiveFrame

Create reusable animation primitives:

- slashIn()
- wipeIn()
- wipeOut()
- rowCascadeIn()
- rowCascadeOut()
- statPunch()
- lightSweep()
- statusPulse()
- imageReveal()
- panelBuild()
- panelCollapse()
- spatialDrift()
- altitudeCountUp()
- numberFlip()
- tickerUpdate()

The goal is to avoid rebuilding the same animation logic for each template.

====================================================================
MOTION DESIGN REQUIREMENTS
====================================================================

All templates should have:

- intro animation
- hold/loop animation
- outro animation
- reset state

Motion should feel:

- fast
- layered
- confident
- athletic
- broadcast-polished

Use:

- staggered row reveals
- diagonal wipes
- sliding masks
- light sweeps
- impact flashes
- easing
- overshoot
- depth/parallax
- team-color glows
- subtle hold motion

Avoid:

- slow fades only
- generic Bootstrap-like components
- flat tables
- plain static text
- animations that make text unreadable

====================================================================
GRAPHIC IDEAS TO INCLUDE OR LEAVE ROOM FOR
====================================================================

Design the system so these future graphics can be added easily:

1. Opening event title sequence
- “COLLEGIATE ROCKET CHAMPIONSHIP”
- cinematic opener
- rocket field energy
- national/international competition feel

2. Division leaderboard
- rankings by category
- expected altitude
- actual altitude
- successful flights

3. Altitude chase graphic
- animated vertical climb scale
- current team target vs record/leader

4. Rocket anatomy graphic
- nose cone
- payload
- avionics
- motor
- recovery
- fins
- callouts on image or 3D model

5. Team walk-up graphic
- hype card before a team comes to pad
- team photo, rocket, stats

6. Launch replay bumper
- quick “REPLAY” stinger
- pad/team/rocket metadata

7. Recovery status bug
- “RECOVERY IN PROGRESS”
- “ROCKET RECOVERED”
- “AWAITING ALTITUDE DATA”

8. Weather / range condition graphic
- wind
- temperature
- ceiling
- range status
- launch hold reason

9. Schedule/rundown graphic
- upcoming blocks
- division times
- awards
- lunch break
- range operations

10. Sponsor-safe graphic slots
- if sponsors are needed later
- make them separate and not baked into templates

11. Interview lower third
- name
- role
- university/team
- social handle if desired

12. Judge/expert lower third
- person name
- title
- organization
- judging role

13. Explainer graphic
- “What is an M-class motor?”
- “How scoring works”
- “What happens during recovery?”

14. Record watch graphic
- event record
- target to beat
- current leading altitude

15. Flight timeline graphic
- ignition
- boost
- coast
- apogee
- deployment
- recovery

16. Safety/range hold explainer
- clear status without making the event feel broken

17. Category title card
- “10K COTS”
- “30K SRAD”
- “Payload Challenge”
- adaptable to actual divisions

18. Finals / awards package
- podium
- winner cards
- category winners
- team photos

The architecture should make these templates straightforward to add later.

====================================================================
DATABASE / STORAGE GUIDANCE
====================================================================

Use the existing project’s backend/database if one exists.

If there is not yet a backend, implement the data layer behind an abstraction so the app can start with local/mock data and later move to a real database.

Create a repository/service layer such as:

- TeamService
- RocketService
- PadService
- QueueService
- LaunchService
- MediaService
- GraphicsStateService

Avoid scattering database calls throughout UI components.

The UI should consume typed data from services/hooks.

Support real-time updates if feasible:

- when input tool changes pad/queue state
- controller sees updated state
- overlay can update currently live graphics if the operator allows live updates

Be careful with live updates:

The overlay should not surprise the broadcast operator by changing major graphics without control.

Provide a setting:

- auto-update live graphic data: on/off

====================================================================
GRAPHICS DATA BINDING
====================================================================

Each graphics template should declare what data it needs.

Examples:

LowerThirdTeamId requires:

- team
- rocket optional

HalfScreenRocketStats requires:

- team
- rocket

LaunchLineupBoard requires:

- pads
- queue
- launched flights

PadStatusCard requires:

- pad
- team optional
- rocket optional

ResultsBoard requires:

- flights/results

The controller should help the operator select valid data for each template.

If data is missing, graphics should show graceful placeholders rather than breaking.

Examples:

- “TBD”
- “AWAITING DATA”
- placeholder image
- hidden optional row

====================================================================
LIVE GRAPHIC TRANSITIONS
====================================================================

Support transitions between graphics.

Examples:

- Clear current graphic, then animate in new graphic.
- Cross-transition if compatible.
- Wipe current graphic out, then wipe next in.
- Replace data inside same template with update animation.

Required commands:

- PREVIEW_GRAPHIC
- TAKE_GRAPHIC
- UPDATE_LIVE_GRAPHIC
- ANIMATE_OUT
- CLEAR_OVERLAY
- RESET_OVERLAY

Existing rocket-intro commands should still work.

====================================================================
SUGGESTED FILE STRUCTURE
====================================================================

Adapt to the existing project, but aim for something like:

src/
  routes/
    OverlayPage.tsx
    ControllerPage.tsx
    InputPage.tsx
    TeamPortalPage.tsx
    DevPreviewPage.tsx

  graphics/
    registry/
      graphicRegistry.ts
      graphicTypes.ts

    templates/
      rocketIntro/
      launchLineup/
      lowerThirdTeam/
      rocketStatsHalfScreen/
      onDeckBug/
      resultsBoard/
      padStatusCard/
      teamProfile/
      launchStinger/
      altitudeComparison/
      eventStatus/

    primitives/
      BroadcastPanel.tsx
      StatRow.tsx
      StatChip.tsx
      StatusBadge.tsx
      TeamIdentityBlock.tsx
      ImageFrame.tsx
      AltitudeGauge.tsx
      DiagonalWipe.tsx
      LightSweep.tsx
      PerspectiveFrame.tsx

    animation/
      animationPrimitives.ts
      timelineController.ts
      transitions.ts

  eventData/
    types.ts
    sampleData.ts
    services/
      TeamService.ts
      RocketService.ts
      PadService.ts
      QueueService.ts
      LaunchService.ts
      MediaService.ts
      GraphicsStateService.ts

  cue/
    cueTypes.ts
    CueBus.ts
    BroadcastChannelCueBus.ts
    WebSocketCueBus.ts

  styles/
    broadcastTheme.css
    graphicsBase.css
    controller.css
    input.css
    teamPortal.css

====================================================================
ACCEPTANCE CRITERIA
====================================================================

This phase is complete when:

1. Existing rocket intro graphic still works.
2. App supports multiple registered graphics templates.
3. Overlay can render a selected template from the registry.
4. Controller can select, preview, cue, and clear graphics.
5. Input tool can manage teams, rockets, pads, queue, and launch status.
6. Launch Lineup Board exists with at least 3 variants:
   - broadcast table
   - spatial drone overlay
   - launch control wall
7. Lower Third Team ID graphic exists with multiple layout variants.
8. Half-Screen Rocket Stats graphic exists.
9. On Deck / Up Next bug exists.
10. Already Launched / Results Board exists.
11. Pad Status Card exists.
12. Team Profile Card exists.
13. Graphics are data-driven from shared event state.
14. Missing data is handled gracefully.
15. Team-upload portal exists or is scaffolded with approval workflow.
16. Uploaded images can be associated with teams/rockets.
17. Unapproved submitted content does not appear in live graphics.
18. Overlay remains transparent and OBS-friendly.
19. Chroma-key fallback still works.
20. Graphics have intro, hold, and outro animations.
21. Graphics feel like a premium sports broadcast package.
22. Code is modular enough to add future templates.
23. Performance remains good at 1920x1080.
24. Documentation explains how to add a new graphics template.

====================================================================
IMPLEMENTATION PRIORITIES
====================================================================

Priority 1:
Build the template system and data-binding architecture correctly.

Priority 2:
Make the Launch Lineup Board look incredible.

Priority 3:
Make the lower third and half-screen rocket stats graphic production-ready.

Priority 4:
Build the input tool so event staff can manage the live competition state.

Priority 5:
Build the team portal with moderation/approval.

Priority 6:
Add additional templates and variants.

Do not over-focus on making the input tool visually flashy.

The input tool should be clear and reliable.

The broadcast graphics should be fucking amazing.

====================================================================
QUALITY BAR
====================================================================

This should feel like the graphics package for the biggest college rocket competition in the world.

The viewer should feel premium.
The motion should feel cinematic.
The data should feel live.
The graphics should feel spatial and layered.
The lineups should feel like launch control meets sports broadcast.
The lower thirds should feel like ESPN/NBC/Olympics-level energy, but with original design.
The half-screen rocket stats should make technical rocket data feel exciting.

Do not make basic web tables.
Do not make flat cards.
Do not make generic admin UI graphics.
Do not make everything fade in slowly.

Make it fast, dimensional, sharp, readable, and broadcast-ready.
```

Please build comprehensive animations for the following:

Research Level 3, high power rocketry and the Internation Rocket Engineering Comeptition by ESRA if you need any additional context to help build these out. 

**“Rocket Anatomy” explainer:** a half-screen or full-screen graphic that labels the nose cone, avionics bay, payload, motor, recovery system, fins, and expected apogee. Great for filling downtime and making the nerd details feel premium.

**“Record Watch” graphic:** current team target altitude versus event record, category leader, or school record. This gives the broadcast stakes.

**“Flight Timeline” graphic:** ignition, boost, coast, apogee, deployment, recovery. This is perfect for explaining what viewers are about to see.

**“Recovery Status” bug:** after a launch, keep a small graphic onscreen showing “Recovery in Progress,” “Awaiting Altitude Data,” “Rocket Recovered,” or “Official Altitude Pending.”

**“Replay Stinger”:** a fast 0.7-second transition into replay with pad/team/rocket metadata.

**“Range Status” banner:** useful when there is a hold, wind check, recovery operation, or pad reset. Make the downtime look intentional instead of awkward.

**“Division Leaderboard”:** Olympic-style rankings by category, expected altitude, achieved altitude, successful flights, or judges’ score.

The key move is separating **event data**, **graphics control**, and **overlay rendering**. That will keep this from becoming a mess once you have 10+ graphics.


I want to be able to trigger all of these graphics from the admin panel as well as with Companion - https://bitfocus.io/companion - We should build out buttons and an interface to be able to set up companion to trigger these animations etc.

