I can’t open a live Canvas from here, but here is the **single full prompt** you can paste into your coding agent as-is.

```text
You are an expert front-end engineer, real-time graphics programmer, Three.js/Babylon.js/WebGL specialist, and broadcast motion designer.

Build a browser-based broadcast graphics overlay tool for a college rocket competition.

The tool should create high-energy sports-broadcast-style graphics centered around a 3D rocket model. The goal is to make the graphic feel like a premium live sports package, video-game player intro, Olympic athlete stat card, esports hype graphic, or NFL-style team/player preview — not like a normal website with a few animations.

The main hero graphic should feature a 3D CAD-style rocket that whips into the center of the screen, rotates side-to-side in a dramatic showcase pose, reveals team/stat information with aggressive animated panels and typography, holds until cued, and then launches out of frame with flame, smoke, sparks, speed streaks, and shockwave effects.

The final tool must run entirely in the browser and be usable as an OBS Browser Source or similar broadcast overlay source.

====================================================================
PRIMARY GOAL
====================================================================

Create a real-time browser graphics package for a college rocket competition.

The operator should be able to cue a team intro animation that includes:

- A 3D rocket model.
- High-energy whip-in animation.
- Hero rotation / showcase pose.
- Animated team name.
- Animated school/university name.
- Animated rocket/stat information.
- A big stat line such as “10,000 FT TARGET ALTITUDE”.
- Layered broadcast panels, diagonal wipes, light streaks, particles, smoke, glows, and launch effects.
- A launch-out animation where the rocket exits with flame, smoke, and motion trails.

This should look polished, intense, and broadcast-ready.

Do not build a generic dashboard.
Do not build a simple lower third.
Do not build a flat web page.

Build a cueable, layered, GPU-accelerated broadcast overlay system.

====================================================================
CREATIVE DIRECTION
====================================================================

Visual references and feel:

- Premium sports broadcast package.
- NFL / college football player intro.
- Olympic athlete stat card.
- Esports match intro.
- Rocket launch broadcast.
- Futuristic aerospace competition.
- High-energy motion graphics.
- Glossy, metallic, dimensional, layered, cinematic.

The design should feel:

- Fast.
- Loud.
- Aggressive.
- Premium.
- Technical.
- Athletic.
- Competitive.
- Aerospace-themed.
- Dimensional, not flat.
- Built for live broadcast.

Use:

- Diagonal wipes.
- Fast light streaks.
- Glowing edges.
- Layered panels.
- Metallic gradients.
- Beveled shapes.
- Motion blur-like trails.
- Smoke wisps.
- Sparks.
- Flame.
- Shockwave rings.
- Subtle scanlines or noise overlays.
- Rim lighting on the rocket.
- Team-color-driven gradients.
- Animated text masks.
- Heroic camera motion.

Avoid:

- Plain rectangles.
- Static cards.
- Flat colors.
- Generic website UI.
- Slow corporate transitions.
- Copyrighted league/team logos.
- Anything that looks like a slide deck.

The style may be inspired by modern sports graphics, but all visuals must be original.

====================================================================
TECH STACK FLEXIBILITY
====================================================================

The project must be browser-based and OBS/browser-source friendly.

The exact rendering stack is flexible. Choose the architecture that produces the best real-time broadcast graphics while remaining reliable on a typical production laptop.

Suggested default stack, but not mandatory:

- Vite.
- TypeScript.
- React for routing, control UI, and high-level app structure.
- Three.js or Babylon.js for 3D rocket rendering.
- WebGL2 as the reliable production baseline.
- Optional WebGPU enhancement if available.
- GSAP or equivalent imperative timeline library for choreography.
- PixiJS or a custom WebGL shader layer for advanced 2D broadcast effects if useful.
- BroadcastChannel for simple local development cueing.
- WebSocket fallback if needed for OBS/control-page reliability.

Important renderer requirement:

Do not depend exclusively on WebGPU.

WebGPU may be used as an enhancement, but the production baseline must be reliable in normal browser and OBS-style environments. Use WebGL2 as the safe default unless there is a very strong reason not to.

You may choose between these rendering approaches:

Option A: Three.js-first architecture
- Use Three.js for the 3D rocket, camera, lighting, materials, particles, smoke, flame, and post-processing.
- Use WebGLRenderer as the production baseline.
- Optionally support WebGPURenderer when available.
- Use GLTFLoader for .glb/.gltf rocket models.
- Use an animation timeline to coordinate Three.js transforms, camera moves, particles, CSS/SVG panels, and text.

Option B: Hybrid Three.js + PixiJS architecture
- Use Three.js for the 3D rocket and 3D scene.
- Use PixiJS or a custom WebGL canvas layer for 2D broadcast effects such as diagonal slashes, light streaks, shockwaves, glow passes, sprite particles, and speed trails.
- Use DOM/SVG/CSS for crisp operator-editable text and stat panels.
- Composite all layers with transparent backgrounds.
- Prefer this option if it produces better motion-graphics polish than CSS alone.

Option C: Babylon.js architecture
- Consider Babylon.js if it provides better out-of-the-box PBR lighting, camera tooling, post-processing, particle systems, or glTF handling for this project.
- If Babylon.js is chosen, the project still needs the same overlay/control/cue architecture.
- Briefly explain why Babylon.js was selected over Three.js.

Option D: Custom WebGL/WebGPU shader effects
- Use custom shaders where they meaningfully improve the broadcast look:
  - speed streaks
  - flame distortion
  - heat haze
  - smoke turbulence
  - animated glows
  - shockwaves
  - wipe masks
  - energy fields
- Do not over-engineer the whole project as raw WebGL unless it clearly improves visual quality and remains maintainable.

Decision requirement:

Before implementing, briefly document the chosen rendering architecture and explain:

- Why this stack was chosen.
- What renders the 3D rocket.
- What renders 2D effects.
- What renders text.
- How transparency works.
- How OBS compatibility is preserved.
- What the fallback path is if WebGPU is unavailable.

====================================================================
BROADCAST OUTPUT REQUIREMENTS
====================================================================

The overlay page must be designed for broadcast compositing.

Support:

1. True transparent background / alpha output.
2. Fallback chroma-key mode.
3. Configurable key color, defaulting to bright green or magenta.
4. 1920x1080 default layout.
5. No scrollbars.
6. No page margins.
7. No visible UI controls on the overlay route.
8. Safe margins for text.
9. Smooth animation at 60 fps where possible.
10. Clean reset to an empty/transparent state.

The overlay must be usable in OBS as a Browser Source.

Background modes:

- transparent
- chroma green
- chroma magenta
- dev dark
- dev gradient

The overlay should support real alpha first, chroma key second.

====================================================================
PAGES / ROUTES
====================================================================

Create at least three routes:

--------------------------------------------------------------------
1. /overlay
--------------------------------------------------------------------

This is the clean broadcast output.

It should render only the graphics overlay.

No visible controls.
No debug UI unless explicitly toggled from the control page.
No scrollbars.
No body margin.
Transparent background by default.

This is what OBS captures.

--------------------------------------------------------------------
2. /control
--------------------------------------------------------------------

This is the operator control panel.

The control page can be practical and simple. It does not need to look like the final broadcast graphic.

It should allow the operator to:

- Select a team preset.
- Edit team name.
- Edit school/university name.
- Edit rocket name.
- Edit target altitude.
- Edit motor class.
- Edit competition division.
- Edit launch window or other optional metadata.
- Choose primary team color.
- Choose secondary team color.
- Choose accent color.
- Upload or choose a rocket model.
- Set model orientation offsets.
- Set model scale if needed.
- Trigger PLAY INTRO.
- Trigger HOLD.
- Trigger LAUNCH OUT.
- Trigger RESET.
- Toggle transparent/chroma/dev background mode.
- Toggle performance mode.
- Toggle safe-area guides.
- See current overlay state.

Main buttons should be large and operator-friendly:

- PLAY INTRO
- LAUNCH OUT
- RESET

--------------------------------------------------------------------
3. /dev-preview
--------------------------------------------------------------------

This is a development/testing page.

It should show the overlay composited over a temporary test background so transparency and effects can be checked without OBS.

The dev preview may include:

- dark gradient background
- test bars
- field/crowd-style background
- checkerboard transparency preview
- safe-area guides

====================================================================
MAIN ANIMATION SEQUENCE
====================================================================

Build the animation as a choreographed timeline with clear named phases.

The timing should be easy to tune.

--------------------------------------------------------------------
Phase 0: IDLE / RESET
--------------------------------------------------------------------

State name: IDLE

- Nothing visible except the transparent canvas/background.
- All panels hidden.
- Rocket hidden or offscreen.
- Particle systems dormant.
- Ready to be cued.

--------------------------------------------------------------------
Phase 1: ENERGY PRE-HIT
--------------------------------------------------------------------

State name: PRE_HIT

Visual goal:
Build anticipation before the rocket enters.

Elements:

- Quick flash/streak elements from screen edges.
- Diagonal wipe or slash across frame.
- Subtle smoke wisps.
- Small sparks or particles.
- Brief lens-flare-like sweep.
- Fast, aggressive motion.

Approximate duration:
300-600 ms.

--------------------------------------------------------------------
Phase 2: ROCKET WHIP-IN
--------------------------------------------------------------------

State name: WHIP_IN

Visual goal:
The 3D rocket enters with extreme speed and force.

Elements:

- Rocket starts offscreen or deep in Z-space.
- Rocket moves rapidly into center.
- It should overshoot slightly, then snap back into hero position.
- Use strong easing.
- Add motion-blur-like trails, ghost copies, streak particles, or ribbon trails.
- Camera should feel dynamic, like a broadcast camera catching the hero object.
- Rocket should feel heavy, fast, and dimensional.

Approximate duration:
700-1200 ms.

--------------------------------------------------------------------
Phase 3: HERO ROTATE
--------------------------------------------------------------------

State name: HERO_ROTATE

Visual goal:
Rocket settles into a premium 3D showcase pose.

Elements:

- Rocket centered.
- Large and heroic.
- Rotates side-to-side.
- Rotation should use easing, not linear robotic spinning.
- Add dramatic rim lighting.
- Add metallic reflections or PBR-like material treatment.
- Add subtle camera drift.
- Add particle atmosphere around the rocket.
- Rocket should feel like the centerpiece of a sports stat graphic.

The rotation should be able to continue through the hold state.

--------------------------------------------------------------------
Phase 4: TEAM / STAT PANEL REVEAL
--------------------------------------------------------------------

State name: STAT_REVEAL

Visual goal:
Team identity and key flight stats slam onto screen around the rocket.

Required text fields:

- Team name, for example: “TEAM ASTRA”
- School name, for example: “WESTERN TECH ROCKETRY”
- Rocket name, for example: “AEGIS Mk II”
- Target altitude, for example: “10,000 FT”
- Label for altitude, for example: “TARGET ALTITUDE”
- Motor class, for example: “M-CLASS”
- Division, for example: “COLLEGIATE HIGH-POWER”

The target altitude should be a major visual element.

Text animation should include combinations of:

- Slide-in.
- Wipe reveal.
- Mask reveal.
- Scale punch.
- Glow burst.
- Underline streak.
- Gradient fill movement.
- Light sweep across text.
- Small shake or impact moment.
- Diagonal panel expansion.
- Numeric stat emphasis.

Text must remain readable.

Long team names should fit safely inside the 16:9 frame.

--------------------------------------------------------------------
Phase 5: HERO HOLD / LOOP
--------------------------------------------------------------------

State name: HOLD

Visual goal:
The graphic stays live on air until the operator triggers launch-out.

Elements:

- Rocket continues subtle side-to-side hero rotation.
- Panels shimmer subtly.
- Gradients move slowly.
- Light sweeps occasionally pass over text.
- Smoke and particles continue at a low level.
- Nothing should feel frozen.
- Nothing should become distracting.
- This state must be able to hold indefinitely.

--------------------------------------------------------------------
Phase 6: LAUNCH OUT
--------------------------------------------------------------------

State name: LAUNCH_OUT

Visual goal:
The rocket ignites and exits frame dramatically.

Elements:

- Rocket ignition flash.
- Flame plume.
- Smoke burst.
- Shockwave ring.
- Sparks.
- Speed streaks.
- Rocket launches upward/outward or toward camera and offscreen.
- Text panels wipe away with diagonal high-energy motion.
- Smoke lingers briefly.
- Effects fade out.
- Return to IDLE.

Approximate duration:
1.2-2.5 seconds.

====================================================================
3D ROCKET REQUIREMENTS
====================================================================

The tool must support a 3D rocket model as the hero element.

Model support:

- Load .glb files.
- Load .gltf files.
- Provide a default placeholder rocket if no model is provided.
- The placeholder rocket can be built from primitives:
  - cylinder body
  - cone nose
  - fins
  - nozzle
  - simple material accents

CAD workflow:

Most CAD files should be converted/exported to .glb or .gltf before being used in the browser.

Do not attempt to directly load heavyweight native CAD formats as the primary workflow.

Model handling:

- Auto-center the model.
- Auto-scale the model to fit the hero frame.
- Allow configurable rotation/orientation offsets because CAD models may use different axes.
- Allow configurable scale override.
- Allow model replacement from the control page.
- Dispose GPU resources when replacing models.
- Handle model loading errors gracefully.
- If model load fails, fall back to placeholder rocket.

Material and lighting options:

- Metallic material boost.
- Roughness control.
- Team-color accent tint.
- Rim-light intensity.
- Optional emissive accents.
- Strong key light.
- Strong rim/back light.
- Subtle fill light.
- Environment-style reflections if feasible.

Renderer requirements:

- Transparent renderer background.
- Correct alpha output.
- High-DPI support without destroying performance.
- Sensible camera defaults.
- Responsive to 1920x1080 and 4K if possible.

====================================================================
BROADCAST EFFECTS REQUIREMENTS
====================================================================

Implement browser-friendly visual effects.

Required effects:

- Smoke particles.
- Flame plume for launch-out.
- Sparks.
- Speed streaks.
- Light streaks.
- Diagonal slash panels.
- Shockwave ring.
- Glow bursts.
- Text light sweeps.
- Background atmosphere while preserving transparency.
- Motion-trail effect during whip-in and launch-out.

Optional effects if performance allows:

- Heat haze near flame.
- Turbulent smoke.
- Noise texture overlay.
- Scanline texture.
- Subtle chromatic aberration.
- Bloom-like glow.
- Depth-of-field-like focus effect.
- Additive particle streaks.
- Trail ribbons.
- Holographic grid accents.
- Technical measurement ticks.
- Altitude scale markings.

Performance note:

Do not make effects so heavy that they drop frames on a typical broadcast laptop.

Provide a performance mode that reduces:

- particle count
- shadow quality
- post-processing
- smoke complexity
- trail complexity
- glow intensity or layer count

====================================================================
TYPOGRAPHY REQUIREMENTS
====================================================================

Use strong sports-broadcast typography.

Text should feel:

- bold
- condensed
- uppercase
- sharp
- athletic
- high contrast
- readable at 1080p
- premium

Use CSS font stacks that work locally, but make it easy to swap in a custom font later.

Typography treatment should include:

- uppercase labels
- bold condensed headings
- large numeric stats
- letter spacing
- animated masks
- gradient fills
- bevel or inner-shadow effect where appropriate
- glowing edges
- light sweeps
- impact moments

The altitude stat should be visually dominant.

Example hierarchy:

TEAM ASTRA
WESTERN TECH ROCKETRY

10,000 FT
TARGET ALTITUDE

AEGIS Mk II
M-CLASS / COLLEGIATE HIGH-POWER

====================================================================
LAYOUT REQUIREMENTS
====================================================================

Default composition:

- 16:9 canvas.
- 1920x1080 design target.
- Rocket large and centered.
- Rocket occupies roughly 35-50% of screen height.
- Team name large and prominent.
- School name slightly smaller.
- Target altitude as a major stat block.
- Supporting labels below or beside it.
- Diagonal panels and animated accents frame the rocket without hiding it.
- Keep major text inside safe margins.
- Make layout resilient to different team name lengths.

Suggested composition:

- Rocket centered or slightly right of center.
- Team name left or lower-left.
- Altitude stat lower-third or right-side stat block.
- School name tucked under team name.
- Technical metadata in smaller panels.
- Diagonal slashes and streaks crossing behind the rocket.

The layout can be creatively adjusted if the result looks more broadcast-quality.

====================================================================
THEMING REQUIREMENTS
====================================================================

The graphic should be driven by team colors.

Use CSS variables or an equivalent theme system:

- --team-primary
- --team-secondary
- --team-accent
- --panel-dark
- --panel-mid
- --panel-light
- --glow-color
- --key-color

Each team preset should be able to change:

- primary color
- secondary color
- accent color
- panel tint
- glow color
- rocket accent color

Colors should not appear flat.

Use:

- gradients
- layered transparency
- additive glows
- metallic-looking highlights
- dark contrast panels
- moving light sweeps

====================================================================
SAMPLE TEAM DATA
====================================================================

Create a team preset data shape similar to this:

{
  id: "astra",
  teamName: "TEAM ASTRA",
  schoolName: "WESTERN TECH ROCKETRY",
  rocketName: "AEGIS Mk II",
  targetAltitude: "10,000 FT",
  altitudeLabel: "TARGET ALTITUDE",
  division: "COLLEGIATE HIGH-POWER",
  motorClass: "M-CLASS",
  launchWindow: "WINDOW A",
  primaryColor: "#ff2a00",
  secondaryColor: "#ffd166",
  accentColor: "#00e5ff",
  modelUrl: "/models/default-rocket.glb"
}

Include at least 3 sample team presets with different visual identities.

Example presets:

1. TEAM ASTRA
- orange / gold / cyan
- energetic, fiery, launch-focused

2. NOVA ROCKETRY
- electric blue / white / violet
- clean, futuristic, high-tech

3. IRON COMET
- red / steel / amber
- heavy, industrial, aggressive

====================================================================
CUE SYSTEM REQUIREMENTS
====================================================================

The /control page must send commands to /overlay.

Support commands:

- LOAD_TEAM
- SET_MODEL
- SET_TEXT
- SET_COLORS
- SET_BACKGROUND_MODE
- SET_PERFORMANCE_MODE
- TOGGLE_SAFE_GUIDES
- PLAY_INTRO
- HOLD
- PLAY_LAUNCH_OUT
- RESET

The /overlay page must listen for commands and update immediately.

For development:
BroadcastChannel is acceptable.

For production/OBS reliability:
Provide either a WebSocket fallback or a clearly documented way to make the control page communicate reliably with the overlay page.

Cue commands should be typed.

Example command shape:

{
  type: "PLAY_INTRO",
  payload: {
    teamId: "astra"
  }
}

Example team load command:

{
  type: "LOAD_TEAM",
  payload: {
    id: "astra",
    teamName: "TEAM ASTRA",
    schoolName: "WESTERN TECH ROCKETRY",
    rocketName: "AEGIS Mk II",
    targetAltitude: "10,000 FT",
    altitudeLabel: "TARGET ALTITUDE",
    division: "COLLEGIATE HIGH-POWER",
    motorClass: "M-CLASS",
    primaryColor: "#ff2a00",
    secondaryColor: "#ffd166",
    accentColor: "#00e5ff",
    modelUrl: "/models/default-rocket.glb"
  }
}

====================================================================
ANIMATION ARCHITECTURE
====================================================================

Create a central animation controller.

It should expose methods similar to:

- init()
- loadTeam(team)
- setModel(modelSource)
- setColors(colors)
- playIntro()
- hold()
- playLaunchOut()
- reset()
- setBackgroundMode(mode)
- setPerformanceMode(mode)
- dispose()

Use explicit animation states:

- IDLE
- PRE_HIT
- WHIP_IN
- HERO_ROTATE
- STAT_REVEAL
- HOLD
- LAUNCH_OUT
- RESETTING

The animation controller must coordinate:

- 3D rocket transforms
- camera movement
- particle intensity
- smoke opacity
- flame ignition
- panel movement
- text reveal
- light sweeps
- shockwave timing
- background/chroma mode
- final cleanup/reset

Important:

Do not rely on React state for frame-by-frame animation.

React is fine for:

- control panel
- page routing
- high-level state
- forms
- presets

Real-time animation should be handled by:

- the rendering engine
- requestAnimationFrame
- GSAP or an equivalent timeline system
- direct imperative updates to Three.js/Babylon/Pixi objects

Animations must be interrupt-safe:

- RESET should cancel current animation and return to idle.
- PLAY_INTRO during active intro should restart cleanly.
- LAUNCH_OUT during HOLD should work immediately.
- LAUNCH_OUT during intro should transition gracefully if possible.
- Loading a new team should not leave old panels/particles visible.
- Replacing a model should dispose old GPU resources.

====================================================================
SUGGESTED FILE STRUCTURE
====================================================================

Use a clean modular structure.

Suggested structure:

src/
  main.tsx

  routes/
    OverlayPage.tsx
    ControlPage.tsx
    DevPreviewPage.tsx

  graphics/
    AnimationController.ts
    RocketScene.ts
    RocketModelLoader.ts
    PlaceholderRocket.ts
    BroadcastPanels.tsx
    ParticleSystem.ts
    SmokeSystem.ts
    FlameSystem.ts
    ShockwaveSystem.ts
    StreakSystem.ts
    PerformanceSettings.ts

  cue/
    CueBus.ts
    cueTypes.ts
    BroadcastChannelCueBus.ts
    WebSocketCueBus.ts

  data/
    sampleTeams.ts

  styles/
    base.css
    overlay.css
    control.css
    panels.css
    effects.css

  utils/
    fitModelToBounds.ts
    colorUtils.ts
    disposeThreeObject.ts

This structure can be adjusted if another organization is better, but keep the code modular and understandable.

====================================================================
PERFORMANCE REQUIREMENTS
====================================================================

Target:

- 60 fps at 1920x1080.
- Good performance on a typical production laptop.
- Reasonable performance at 4K if possible.
- Fast startup.
- Smooth reset.
- No memory leaks from repeated cueing.

Implementation requirements:

- Use requestAnimationFrame correctly.
- Avoid excessive React re-renders.
- Avoid excessive DOM nodes.
- Keep particle counts configurable.
- Dispose old geometries, materials, textures, render targets, and model resources.
- Avoid massive post-processing chains.
- Provide performance mode.
- Avoid expensive layout thrashing.
- Do not animate layout properties when transforms would work better.
- Use GPU-friendly transforms and opacity where appropriate.

Performance mode should reduce:

- particle count
- smoke density
- flame complexity
- shadow quality
- post-processing
- bloom/glow layers
- trail count
- texture resolution if relevant

====================================================================
CONTROL PAGE UX
====================================================================

The control page should be reliable and operator-friendly.

It should include:

- Team preset dropdown.
- Editable team fields.
- Color pickers.
- Model URL field.
- File picker for model upload if feasible.
- Model orientation controls.
- Model scale control.
- Background mode selector.
- Performance mode toggle.
- Safe-area toggle.
- Big cue buttons.
- Current state indicator.
- Last command sent.
- Overlay connection status if using WebSocket.

The control page does not need to look like the broadcast graphic.

Prioritize:

- reliability
- clear buttons
- fast operation
- low chance of operator error

====================================================================
OVERLAY PAGE DETAILS
====================================================================

The overlay page must:

- Fill the viewport.
- Default to 1920x1080 layout scaling.
- Have no scrollbars.
- Have transparent background by default.
- Render the rocket layer.
- Render broadcast effects.
- Render text/stat layers.
- Listen for cue commands.
- Cleanly reset to empty.
- Preserve alpha in the renderers/canvases.
- Avoid showing broken UI if a model fails to load.

CSS basics:

html, body, #root {
  margin: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent;
}

The overlay should be visually empty in IDLE.

====================================================================
DEV PREVIEW DETAILS
====================================================================

The dev-preview page should help verify the overlay.

Include options or a simple built-in mode for:

- checkerboard background
- dark gradient background
- fake broadcast background
- safe-area guides
- animation replay controls
- current state display

This page may reuse the overlay component but show dev controls/backgrounds around it.

====================================================================
OBS / BROADCAST NOTES
====================================================================

Include setup notes explaining:

- Use /overlay as the OBS Browser Source URL.
- Set Browser Source resolution to 1920x1080.
- Use transparent background if supported.
- Use chroma-key mode if alpha transparency is not working.
- Use /control in a normal browser window for operator controls.
- Use /dev-preview for testing without OBS.
- If cueing does not work through BroadcastChannel in OBS, use the WebSocket fallback.

====================================================================
MODEL / CAD NOTES
====================================================================

Include notes explaining:

- Export or convert rocket CAD models to .glb or .gltf.
- Keep model polygon count reasonable.
- Use baked/simple materials where possible.
- Center the model before export if possible.
- If the model appears sideways, use orientation offsets in the control panel.
- If the model appears too large or too small, use model scale controls.
- If no model is loaded, the placeholder rocket appears.

====================================================================
ACCEPTANCE CRITERIA
====================================================================

The project is complete when:

1. Running the app opens /overlay with a transparent background and no visible UI controls.
2. /control can trigger the full intro animation.
3. A default rocket appears if no model is loaded.
4. .glb or .gltf rocket models can be loaded.
5. The rocket whips into the center with high-speed motion.
6. The rocket rotates side-to-side in a hero showcase pose.
7. Team name, school name, rocket name, target altitude, motor class, and division can animate in.
8. The target altitude is visually prominent.
9. The animation can hold indefinitely.
10. The launch-out cue sends the rocket offscreen with flame, smoke, sparks, streaks, and shockwave effects.
11. Text panels wipe away during launch-out.
12. The overlay returns to idle/reset cleanly.
13. Transparent background mode works.
14. Chroma-key fallback mode works.
15. There are at least 3 sample team presets.
16. There is a practical operator control page.
17. There is a dev-preview page.
18. The animation is modular and timing can be tuned.
19. The rendering architecture is documented.
20. Performance mode exists.
21. The code is clean and understandable.

====================================================================
DELIVERABLES
====================================================================

Deliver a complete working project with:

- Source code.
- Install instructions.
- Run instructions.
- OBS setup instructions.
- Explanation of rendering architecture.
- Explanation of cue system.
- Explanation of how to customize team presets.
- Explanation of how to change animation timings.
- Explanation of how to load rocket models.
- Explanation of performance mode.
- Notes on CAD-to-glTF/.glb workflow.

====================================================================
IMPLEMENTATION PRIORITIES
====================================================================

Priority 1:
Make /overlay visually impressive.

Priority 2:
Make cueing reliable.

Priority 3:
Make the 3D rocket presentation feel premium.

Priority 4:
Make team/stat panels feel like real sports broadcast graphics.

Priority 5:
Make the control page usable.

Do not spend most of the effort making a fancy control panel.

The operator UI can be simple.
The broadcast overlay must look excellent.

====================================================================
QUALITY BAR
====================================================================

The final result should make someone say:

“That looks like a real broadcast graphics package.”

Not:

“That looks like a React demo.”

The rocket should feel like a hero object.
The typography should feel like sports TV.
The effects should feel fast and powerful.
The launch-out should feel explosive and satisfying.
The whole thing should be cueable, transparent, and production-friendly.

Err on the side of cinematic motion and visual energy while preserving readability and performance.
```
