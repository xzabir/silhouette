// The exporters: getting a rig, a frame, or a take out of the tab.
// A preset JSON you can keep, a WebM recording of the stage, download
// helpers, and the ffmpeg command that turns either into an MP4 an
// edit suite will accept.

export {
  PRESET_FORMAT,
  PRESET_VERSION,
  PresetError,
  exportPresetJSON,
  parsePreset,
} from './preset';
export type { Preset } from './preset';
export {
  isWebMRecordingSupported,
  recordWebM,
  supportedWebMMimeType,
} from './record';
export type { RecordWebMOptions } from './record';
export { downloadBlob, downloadText, safeFilename } from './download';
export { FFMPEG_NOTE, ffmpegCommand } from './ffmpeg';
export type { FfmpegOptions } from './ffmpeg';
