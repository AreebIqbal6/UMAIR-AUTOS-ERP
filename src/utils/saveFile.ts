import { isTauriDesktop } from './updater';

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revocation so Safari/iOS WebKit finishes reading the blob mid-click.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Saves a generated Blob (PDF, Excel, JSON, CSV) using a native Windows Save As
 * dialog when running inside the Tauri v2 desktop app, or a standard browser
 * download on Web/PWA.
 */
export async function saveBlobAsFile(blob: Blob, defaultFilename: string): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const [{ save }, { writeFile }] = await Promise.all([
        import('@tauri-apps/plugin-dialog'),
        import('@tauri-apps/plugin-fs'),
      ]);
      const ext = defaultFilename.split('.').pop()?.toLowerCase() || '';
      const filePath = await save({
        defaultPath: defaultFilename,
        filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
      });
      if (!filePath) return false;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await writeFile(filePath, bytes);
      return true;
    } catch {
      // Fallback to browser download if native dialog is blocked or unavailable
    }
  }

  triggerBrowserDownload(blob, defaultFilename);
  return true;
}
