// Getting files out of the tab and onto disk.
//
// Everything Silhouette exports — a preset, a recorded WebM, an ffmpeg
// command worth keeping — leaves through here: wrap it in a Blob, point
// a temporary anchor at an object URL, click it, and clean up. No
// server round trip; the footage never had to leave the machine to be
// relit, and neither does the result.

/**
 * Make a filename safe to hand to the browser: no path separators, no
 * characters Windows refuses, no leading dots. Falls back to
 * "silhouette-export" when nothing usable survives.
 */
export function safeFilename(filename: string): string {
  const cleaned = filename
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  return cleaned.length > 0 ? cleaned : 'silhouette-export';
}

/**
 * Download a Blob under `filename`. Returns the filename actually used
 * (after sanitising), so the UI can confirm what landed on disk.
 * Throws a plain-language Error outside a browser document.
 */
export function downloadBlob(blob: Blob, filename: string): string {
  if (
    typeof document === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Downloads need a browser document; there is none here.');
  }
  const name = safeFilename(filename);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  // Firefox only honours the click if the anchor is in the document.
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke after a beat: revoking synchronously can cancel the
  // download in some browsers before it has read the blob.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/**
 * Download text — a preset JSON, an ffmpeg command, a shot note — under
 * `filename`. Defaults to plain text; pass "application/json" for
 * presets so the file opens in the right editor.
 */
export function downloadText(
  text: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
): string {
  return downloadBlob(new Blob([text], { type: mimeType }), filename);
}
