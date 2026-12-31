import { saveBlobAsFile } from './saveFile';

export type ShareFileOutcome = 'shared' | 'copied_and_saved' | 'downloaded' | 'cancelled';

export interface ShareFileInput {
  blob: Blob;
  fileName: string;
  mimeType: string;
  title: string;
  text: string;
}

/**
 * Shares a generated PDF or PNG via native Web Share API (WhatsApp/apps picker on phone & supported desktops),
 * and gracefully falls back to clipboard copy (for PNG) + file download on desktop browsers.
 */
export async function shareFileWithFallback(input: ShareFileInput): Promise<ShareFileOutcome> {
  const file = new File([input.blob], input.fileName, { type: input.mimeType });
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;

  if (
    nav &&
    typeof nav.share === 'function' &&
    typeof nav.canShare === 'function' &&
    nav.canShare({ files: [file] })
  ) {
    try {
      await nav.share({ files: [file], title: input.title, text: input.text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  let copiedImage = false;
  if (
    input.mimeType === 'image/png' &&
    nav?.clipboard &&
    typeof nav.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await nav.clipboard.write([new ClipboardItem({ 'image/png': input.blob })]);
      copiedImage = true;
    } catch {
      copiedImage = false;
    }
  }

  await saveBlobAsFile(input.blob, input.fileName);
  return copiedImage ? 'copied_and_saved' : 'downloaded';
}
