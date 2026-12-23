// Recording the stage to WebM, straight from the canvas.
//
// The relight is a live composite, so the simplest honest export is to
// play it and record what the canvas shows: captureStream taps the
// canvas, MediaRecorder encodes it, and drawFrame is called with the
// elapsed time so the caller can move the lights (the headlight sweep,
// the drifting sun patch) as the frames go down.
//
// WebM is what browsers record natively. For an MP4 the edit suite
// will accept, run the result through the ffmpeg command in
// ./ffmpeg.ts — one transcode, no re-render.

export interface RecordWebMOptions {
  /** Frames per second to ask the canvas stream for. Default 30. */
  fps?: number;
  /** Encoder bitrate. Default: the browser's choice for the size. */
  videoBitsPerSecond?: number;
  /** Force a MIME type instead of picking the best supported WebM. */
  mimeType?: string;
}

// Best first: VP9 holds soft window edges and gradients with fewer
// blocks than VP8 at the same bitrate, which matters when the whole
// effect is a feathered patch of light.
const WEBM_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

/** The WebM MIME type this browser can record, or null if it can't. */
export function supportedWebMMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    // Very old implementations record WebM without saying so.
    return 'video/webm';
  }
  for (const candidate of WEBM_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return null;
}

/** Whether recordWebM has any chance of working in this browser. */
export function isWebMRecordingSupported(canvas?: HTMLCanvasElement): boolean {
  if (supportedWebMMimeType() === null) return false;
  if (canvas !== undefined && typeof canvas.captureStream !== 'function') {
    return false;
  }
  return true;
}

/**
 * Record `canvas` for `ms` milliseconds while `drawFrame(elapsedMs)`
 * paints each frame, and resolve with the finished WebM blob.
 *
 * drawFrame is called once at 0 before recording starts (so the first
 * frame is the lit scene, not a blank canvas), then on every animation
 * frame with the elapsed time, and once more at exactly `ms` for the
 * final frame. It may throw — the recording is torn down and the
 * promise rejects with that error.
 *
 * Rejects with a plain-language Error when the browser cannot record
 * (no MediaRecorder, no canvas.captureStream, no WebM encoder — older
 * Safari being the usual suspect), so the UI can say so and offer the
 * frame-sequence export instead of failing silently.
 */
export function recordWebM(
  canvas: HTMLCanvasElement,
  ms: number,
  drawFrame: (elapsedMs: number) => void,
  options: RecordWebMOptions = {},
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    if (!canvas || typeof canvas.captureStream !== 'function') {
      reject(
        new Error(
          'This browser cannot record a canvas (captureStream is missing). ' +
            'Export a frame sequence instead, or try Chrome, Edge, or Firefox.',
        ),
      );
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      reject(
        new Error(
          'This browser has no MediaRecorder, so it cannot record WebM. ' +
            'Export a frame sequence instead, or try Chrome, Edge, or Firefox.',
        ),
      );
      return;
    }
    if (!Number.isFinite(ms) || ms <= 0) {
      reject(
        new Error(
          `Recording length must be a positive number of milliseconds, got ${ms}.`,
        ),
      );
      return;
    }
    const mimeType = options.mimeType ?? supportedWebMMimeType();
    if (mimeType === null) {
      reject(
        new Error(
          'This browser cannot encode WebM. Export a frame sequence instead, ' +
            'or try Chrome, Edge, or Firefox.',
        ),
      );
      return;
    }
    if (
      options.mimeType !== undefined &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      !MediaRecorder.isTypeSupported(options.mimeType)
    ) {
      reject(new Error(`This browser cannot record "${options.mimeType}".`));
      return;
    }

    const fps = options.fps ?? 30;
    let stream: MediaStream;
    let recorder: MediaRecorder;
    try {
      stream = canvas.captureStream(fps);
      recorder = new MediaRecorder(stream, {
        mimeType,
        ...(options.videoBitsPerSecond !== undefined
          ? { videoBitsPerSecond: options.videoBitsPerSecond }
          : {}),
      });
    } catch (error) {
      reject(
        error instanceof Error
          ? error
          : new Error(`Could not start recording: ${String(error)}`),
      );
      return;
    }

    const chunks: Blob[] = [];
    let raf = 0;
    let stopTimer = 0;
    let settled = false;

    const cleanup = (): void => {
      cancelAnimationFrame(raf);
      window.clearTimeout(stopTimer);
      for (const track of stream.getTracks()) track.stop();
    };
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Already stopping; the rejection below is what matters.
        }
      }
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    recorder.ondataavailable = (event: BlobEvent): void => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = (): void => {
      fail(
        new Error(
          "The browser's recorder stopped with an error partway through.",
        ),
      );
    };
    recorder.onstop = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (chunks.length === 0) {
        reject(new Error('Recording finished but produced no video data.'));
        return;
      }
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    };

    // Paint the opening frame before the recorder starts, so frame one
    // is the scene at t=0 rather than whatever the canvas last held.
    try {
      drawFrame(0);
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }

    const startedAt = performance.now();
    const tick = (): void => {
      const elapsed = performance.now() - startedAt;
      if (elapsed >= ms) {
        try {
          drawFrame(ms);
        } catch (error) {
          fail(error);
          return;
        }
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      try {
        drawFrame(elapsed);
      } catch (error) {
        fail(error);
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    try {
      // A timeslice keeps data flowing in chunks, so a long sweep does
      // not sit in one ever-growing buffer until the end.
      recorder.start(100);
    } catch (error) {
      fail(error);
      return;
    }
    raf = requestAnimationFrame(tick);
    // Animation frames pause in a hidden tab; the timer still stops the
    // recording on schedule (with however many frames were painted).
    stopTimer = window.setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, ms + 250);
  });
}
