// The ffmpeg command that turns an export into a deliverable.
//
// The browser can record WebM and write PNG frames, but the edit suite
// wants an MP4 with the original sound on it. Rather than pretend
// otherwise, Silhouette hands over the exact command and lets ffmpeg —
// which is very good at this and already on most editors' machines —
// do the encode. The returned string is meant to be shown, copied, and
// pasted into a terminal; the note travels with it as shell comments,
// so what you paste explains itself.

export interface FfmpegOptions {
  /** Frame rate of an exported frame sequence. Default 24. */
  fps?: number;
  /**
   * Original footage to lay the exported frames over. When set, `input`
   * is treated as a light pass and screen-blended onto this plate —
   * light only ever brightens, which is the same blend the stage uses —
   * and the plate's audio is carried across.
   */
  plate?: string;
  /** H.264 quality, lower is better. Default 18 (visually lossless-ish). */
  crf?: number;
  /** H.264 speed preset. Default "medium". */
  preset?: string;
}

/**
 * How the exported frames are expected to be laid out, for showing next
 * to the command in the UI. The same note is embedded in the command
 * string itself as comments.
 */
export const FFMPEG_NOTE = [
  'Exported frames should be numbered from 1 with no gaps,',
  'e.g. frames/frame-0001.png, frames/frame-0002.png, ...',
  'Run the command from the folder that contains them.',
  'If the light pass was exported on its own, pass the original',
  'footage as the plate and it will be screen-blended underneath,',
  'with its audio carried over.',
].join('\n');

// Single-quote a path for POSIX shells, escaping any quote inside it.
function quote(path: string): string {
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

function isFrameSequence(input: string): boolean {
  return /%\d*d/.test(input) || /\.(png|jpe?g|tiff?|webp)$/i.test(input);
}

function checkPath(value: string, role: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`ffmpegCommand needs a non-empty ${role} path.`);
  }
  return value.trim();
}

/**
 * Build the ffmpeg command for an export.
 *
 * - Frame sequence in, MP4 out:
 *     ffmpegCommand("frames/frame-%04d.png", "relit.mp4")
 * - Recorded WebM in, MP4 out (a straight transcode):
 *     ffmpegCommand("relit.webm", "relit.mp4")
 * - Light pass over the original footage, audio kept:
 *     ffmpegCommand("frames/frame-%04d.png", "relit.mp4",
 *                   { plate: "interview.mp4" })
 *
 * The result is a paste-ready shell snippet: comment lines explaining
 * the frame layout, then the command. H.264 in yuv420p with faststart,
 * because that is the combination every player and edit suite accepts
 * without an argument.
 */
export function ffmpegCommand(
  input: string,
  output: string,
  options: FfmpegOptions = {},
): string {
  const source = checkPath(input, 'input');
  const destination = checkPath(output, 'output');
  const plate =
    options.plate === undefined ? undefined : checkPath(options.plate, 'plate');
  const fps = options.fps ?? 24;
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Frame rate must be a positive number, got ${fps}.`);
  }
  const crf = options.crf ?? 18;
  if (!Number.isFinite(crf) || crf < 0 || crf > 51) {
    throw new Error(`CRF must be between 0 and 51, got ${crf}.`);
  }
  const preset = options.preset ?? 'medium';
  if (!/^[a-z]+$/.test(preset)) {
    throw new Error(`Unknown H.264 preset: ${JSON.stringify(preset)}`);
  }

  const encode = [
    '-c:v libx264',
    `-preset ${preset}`,
    `-crf ${crf}`,
    '-pix_fmt yuv420p',
    '-movflags +faststart',
  ];

  const frames = isFrameSequence(source);
  let command: string;
  if (plate !== undefined) {
    if (!frames) {
      throw new Error(
        'With a plate, the input must be an exported frame sequence ' +
          '(e.g. frames/frame-%04d.png) to screen-blend over it.',
      );
    }
    // Screen blend, matching the stage: the light pass can only add.
    // shortest=1 ends the output with the plate rather than padding
    // past it if the frame count runs long.
    command = [
      'ffmpeg',
      `-i ${quote(plate)}`,
      `-framerate ${fps} -i ${quote(source)}`,
      `-filter_complex "[0:v][1:v]blend=all_mode=screen:all_opacity=1:shortest=1[v]"`,
      `-map "[v]" -map 0:a? -c:a copy`,
      ...encode,
      quote(destination),
    ].join(' ');
  } else if (frames) {
    command = [
      'ffmpeg',
      `-framerate ${fps} -i ${quote(source)}`,
      ...encode,
      quote(destination),
    ].join(' ');
  } else {
    // A recorded WebM (or any video file): transcode, keep any audio.
    command = [
      'ffmpeg',
      `-i ${quote(source)}`,
      '-c:a aac -b:a 192k',
      ...encode,
      quote(destination),
    ].join(' ');
  }

  const note = FFMPEG_NOTE.split('\n').map((line) => `# ${line}`);
  return [...note, command].join('\n');
}
