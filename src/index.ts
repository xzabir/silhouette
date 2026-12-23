// Silhouette — a virtual lighting studio for footage you already
// shot. Draw the window that should have been there, move a patch of
// late sun across a face, let headlights sweep the wall behind
// someone mid-sentence.
//
// The core is the rig: lights as shapes in the frame, keyframed over
// time, sampled at any second. SilhouetteRenderer composites a rig
// over a plate on the GPU; compositePixel is the same maths on the
// CPU, one pixel at a time. Depth comes from a DepthProvider — the
// bundled one is a pseudo-depth heuristic, and the interface is the
// seam where a real depth model plugs in. The exporters turn a rig
// into a preset file you can keep, and a canvas into a WebM you can
// send.

export type {
  DepthLayer,
  Easing,
  Light,
  LightKeyframe,
  LightKind,
  LightSweep,
  Rig,
  RigPreset,
  Rgb,
} from './core/types';

export {
  addLight,
  createLight,
  defaultRig,
  goldenHour,
  headlightsPass,
  moonlight,
  neonPractical,
  noirBlinds,
  presets,
  sampleRig,
  sundayMorning,
  windowAfternoon,
} from './core/rig';

export {
  MAX_LIGHTS,
  ambientOf,
  blindsMask,
  castDirection,
  clamp,
  clamp01,
  compositePixel,
  depthFalloff,
  depthResponse,
  goboMask,
  lightFalloff,
  lightPositionAt,
  normalizeLight,
  normalizeRig,
  parseColor,
  radialFalloff,
  screenBlend,
  shadowOffset,
  shapeMask,
  smoothstep,
} from './core/lighting';
export type { NormalizedLight, NormalizedSweep, Vec3 } from './core/lighting';

export {
  LayeredDepthProvider,
  boxBlurDepth,
  depthAt,
  flatDepth,
  pseudoDepthFromPixels,
} from './core/depth';
export type {
  DepthMap,
  DepthProvider,
  DepthSource,
  LayeredDepthOptions,
} from './core/depth';

export { SilhouetteRenderer, WebGL2UnavailableError } from './core/renderer';
export type { RendererOptions } from './core/renderer';

export {
  FFMPEG_NOTE,
  PRESET_FORMAT,
  PRESET_VERSION,
  PresetError,
  downloadBlob,
  downloadText,
  exportPresetJSON,
  ffmpegCommand,
  isWebMRecordingSupported,
  parsePreset,
  recordWebM,
  safeFilename,
  supportedWebMMimeType,
} from './exporters/index';
export type {
  FfmpegOptions,
  Preset,
  RecordWebMOptions,
} from './exporters/index';
export * as exporters from './exporters/index';
