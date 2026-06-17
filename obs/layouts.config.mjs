// ─────────────────────────────────────────────────────────────────────────────
// ESRA OBS layout config — THE ONE FILE YOU EDIT.
//
// Defines the video sources and the per-layout box geometry. `setup-layouts.mjs`
// reads this and builds one OBS scene per layout, with each shared source placed
// at its box. Because every layout reuses the SAME named sources, the Move
// transition animates each source gliding/scaling between layouts on scene switch.
//
// Canvas is 1920×1080. Boxes are [x, y, w, h] in canvas pixels (top-left origin).
// ─────────────────────────────────────────────────────────────────────────────

export const CANVAS = { w: 1920, h: 1080 };

// ── Source inputs ────────────────────────────────────────────────────────────
// EDIT THESE for your event.

export const YT = {
  // The YouTube *video id* of the live stream (the part after watch?v= or youtu.be/).
  videoId: 'REPLACE_WITH_YOUTUBE_VIDEO_ID',
};

export const VDO = {
  room: 'esra-callins',          // VDO.Ninja room name (case-sensitive)
  password: '',                  // room password ('' = none)
  // The guest's stream id. The director (https://vdo.ninja/?director=esra-callins)
  // shows a "SOLO LINK" per guest — copy that guest's stream id here.
  guest1: 'REPLACE_WITH_GUEST_STREAM_ID',
};

export const CAMS = {
  // Linux V4L2 device paths. `setup-layouts.mjs` enumerates the real devices OBS
  // sees and warns if these aren't valid, so you can correct them. /dev/video0 and
  // /dev/video2 are the usual capture nodes (video1/3 are often metadata nodes).
  // This laptop: /dev/video2 = real color camera, /dev/video0 = IR (face-unlock).
  // cam1 → the real camera; cam2 is a placeholder until a 2nd camera is plugged in.
  cam1: '/dev/video2',
  cam2: '/dev/video0',
};

// Dark backdrop shown behind multi-box layouts so gaps look intentional (ABGR int,
// 0xAABBGGRR). 0xFF140E0A = opaque #0A0E14.
export const BACKDROP_COLOR = 0xff140e0a;

// ── URL builders (verified clean-output params) ──────────────────────────────

export const youtubeEmbedUrl = (videoId) =>
  `https://www.youtube.com/embed/${videoId}` +
  `?autoplay=1&mute=1&controls=0&fs=0&rel=0&iv_load_policy=3&playsinline=1`;

export const vdoSoloUrl = ({ room, password, guest }) =>
  `https://vdo.ninja/?room=${room}` +
  (password ? `&password=${password}` : '') +
  `&view=${guest}&solo&cleanoutput&codec=h264&bitrate=4000`;

// ── Source registry (OBS display name → input kind + settings) ───────────────
// Names here MUST match the names used in LAYOUTS below. Move pairs sources by
// name across scenes, so identical names are what makes a source glide.

export const SOURCES = {
  Backdrop: {
    kind: 'color_source_v3',
    settings: { color: BACKDROP_COLOR, width: CANVAS.w, height: CANVAS.h },
  },
  Background: {
    kind: 'browser_source',
    settings: {
      url: youtubeEmbedUrl(YT.videoId),
      width: CANVAS.w,
      height: CANVAS.h,
      reroute_audio: true,       // "Control audio via OBS"
      shutdown: false,           // do NOT shut down when hidden
      restart_when_active: false,
    },
  },
  'Webcam 1': {
    kind: 'v4l2_input',
    settings: { device_id: CAMS.cam1 },
  },
  'Webcam 2': {
    kind: 'v4l2_input',
    settings: { device_id: CAMS.cam2 },
  },
  'Call-in 1': {
    kind: 'browser_source',
    settings: {
      url: vdoSoloUrl({ ...VDO, guest: VDO.guest1 }),
      width: CANVAS.w,
      height: CANVAS.h,
      reroute_audio: true,       // route guest audio into OBS mixer
      shutdown: false,           // keep WebRTC peer alive when hidden
      restart_when_active: false,
    },
  },
};

// ── Layouts ──────────────────────────────────────────────────────────────────
// Each layout is an ordered list (BOTTOM → TOP) of items placed in that scene.
//   { source, full: true }     → fill the whole 1920×1080 canvas
//   { source, box: [x,y,w,h] } → fit into that box (default "cover")
//   add  fit: 'contain'        → letterbox instead of cover/crop
//
// A source absent from a layout simply isn't in that scene; Move then slides/zooms
// it in or out. A source present in two layouts glides between its boxes.

export const LAYOUTS = {
  'Layout — Full': [
    { source: 'Backdrop', full: true },
    { source: 'Background', full: true },
  ],

  'Layout — PiP cam': [
    { source: 'Backdrop', full: true },
    { source: 'Background', full: true },
    { source: 'Webcam 1', box: [1400, 770, 480, 270] },
  ],

  'Layout — Local | Call-in': [
    { source: 'Backdrop', full: true },
    { source: 'Webcam 1', box: [0, 0, 960, 1080] },
    { source: 'Call-in 1', box: [960, 0, 960, 1080] },
  ],

  'Layout — Local | Stream': [
    { source: 'Backdrop', full: true },
    { source: 'Background', box: [660, 200, 1200, 675] },
    { source: 'Webcam 1', box: [60, 380, 560, 315] },
  ],

  'Layout — 3-box (cams + call-in)': [
    { source: 'Backdrop', full: true },
    { source: 'Webcam 1', box: [30, 371, 600, 338] },
    { source: 'Webcam 2', box: [660, 371, 600, 338] },
    { source: 'Call-in 1', box: [1290, 371, 600, 338] },
  ],

  // NEW (per request): stream | call-in | local cam.
  // The YouTube Background shrinks from full-screen into the left box.
  'Layout — 3-box (stream | call-in | cam)': [
    { source: 'Backdrop', full: true },
    { source: 'Background', box: [30, 371, 600, 338] },
    { source: 'Call-in 1', box: [660, 371, 600, 338] },
    { source: 'Webcam 1', box: [1290, 371, 600, 338] },
  ],
};

// Scene activated at the end of setup.
export const DEFAULT_SCENE = 'Layout — Full';

// Move transition defaults applied if a Move transition is found.
export const MOVE = { durationMs: 400 };
