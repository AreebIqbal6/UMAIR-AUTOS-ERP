import {
  CURRENT_APP_VERSION,
  compareVersions,
  fetchRemoteVersionInfo,
  isVersionOutdated,
} from './versionEnforcer';

const AUTO_RELOAD_ATTEMPT_KEY = 'umair_autos_ota_reload_version';
const DEFAULT_CLOUD_API_BASE = 'https://umairautoserp.vercel.app';

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getRuntimeLabel(): 'Desktop App' | 'Web App' {
  return isTauriDesktop() ? 'Desktop App' : 'Web App';
}

export function getCloudApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return (configured || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '');
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number | null;
  phase: 'downloading' | 'installing' | 'restarting';
}

export interface AppUpdateInfo {
  mode: 'desktop' | 'web';
  currentVersion: string;
  availableVersion: string;
  minRequiredVersion: string;
  mandatory: boolean;
  releaseNotes: string;
  publishedAt?: string;
}

export interface AvailableAppUpdate {
  update: AppUpdateInfo;
  install: (onProgress?: (progress: UpdateDownloadProgress) => void) => Promise<void>;
}

export function hasAttemptedAutoReloadFor(version: string): boolean {
  try {
    return sessionStorage.getItem(AUTO_RELOAD_ATTEMPT_KEY) === version;
  } catch {
    return false;
  }
}

export function markAutoReloadAttemptedFor(version: string): void {
  try {
    sessionStorage.setItem(AUTO_RELOAD_ATTEMPT_KEY, version);
  } catch {
    // ignore storage errors
  }
}

export function executeDirectHardReload(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('erp_v', Date.now().toString());
  window.location.href = url.toString();
  window.setTimeout(() => {
    window.location.reload();
  }, 400);
}

export async function triggerSafeWebHardReload(targetVersion?: string): Promise<void> {
  if (targetVersion) {
    markAutoReloadAttemptedFor(targetVersion);
  }
  // 1,000ms fail-safe reload so hung Service Worker / CacheStorage APIs never freeze the screen.
  const safetyTimer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => executeDirectHardReload(), 1000)
      : undefined;

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) {
        if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
        await r.update().catch(() => {});
        await r.unregister().catch(() => {});
      }
    }
    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // continue reload even if cache cleanup is unavailable
  } finally {
    if (safetyTimer !== undefined) window.clearTimeout(safetyTimer);
    executeDirectHardReload();
  }
}

export async function checkForAppUpdate(): Promise<AvailableAppUpdate | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  if (isTauriDesktop()) {
    const [{ check }, remoteMeta] = await Promise.all([
      import('@tauri-apps/plugin-updater'),
      fetchRemoteVersionInfo(getCloudApiBaseUrl()).catch(() => ({
        latestVersion: CURRENT_APP_VERSION,
        minRequiredVersion: CURRENT_APP_VERSION,
        releaseNotes: '',
        updatedAt: '',
      })),
    ]);

    const tauriUpdate = await check();
    if (!tauriUpdate) return null;

    const remoteVersion = tauriUpdate.version.replace(/^[vV]/, '').trim();
    if (compareVersions(remoteVersion, CURRENT_APP_VERSION) <= 0) {
      return null;
    }

    const mandatory = isVersionOutdated(CURRENT_APP_VERSION, remoteMeta.minRequiredVersion);
    const releaseNotes = (tauriUpdate.body || remoteMeta.releaseNotes || '').trim();

    return {
      update: {
        mode: 'desktop',
        currentVersion: CURRENT_APP_VERSION,
        availableVersion: remoteVersion,
        minRequiredVersion: remoteMeta.minRequiredVersion,
        mandatory,
        releaseNotes,
        publishedAt: tauriUpdate.date,
      },
      install: async (onProgress) => {
        let downloadedBytes = 0;
        let totalBytes: number | null = null;

        await tauriUpdate.downloadAndInstall((event) => {
          if (event.event === 'Started') {
            totalBytes = event.data.contentLength ?? null;
            onProgress?.({
              percent: 0,
              downloadedBytes: 0,
              totalBytes,
              phase: 'downloading',
            });
          } else if (event.event === 'Progress') {
            downloadedBytes += event.data.chunkLength;
            const percent =
              totalBytes && totalBytes > 0
                ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100))
                : 0;
            onProgress?.({
              percent,
              downloadedBytes,
              totalBytes,
              phase: 'downloading',
            });
          } else if (event.event === 'Finished') {
            onProgress?.({
              percent: 100,
              downloadedBytes,
              totalBytes,
              phase: 'installing',
            });
          }
        });

        onProgress?.({
          percent: 100,
          downloadedBytes,
          totalBytes,
          phase: 'restarting',
        });

        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      },
    };
  }

  const info = await fetchRemoteVersionInfo();
  const hasNewer = compareVersions(info.latestVersion, CURRENT_APP_VERSION) > 0;
  const mandatory = isVersionOutdated(CURRENT_APP_VERSION, info.minRequiredVersion);
  if (!hasNewer && !mandatory) {
    return null;
  }

  return {
    update: {
      mode: 'web',
      currentVersion: CURRENT_APP_VERSION,
      availableVersion: info.latestVersion,
      minRequiredVersion: info.minRequiredVersion,
      mandatory,
      releaseNotes: info.releaseNotes,
      publishedAt: info.updatedAt,
    },
    install: async (onProgress) => {
      onProgress?.({
        percent: 100,
        downloadedBytes: 0,
        totalBytes: null,
        phase: 'restarting',
      });
      await triggerSafeWebHardReload(info.latestVersion);
    },
  };
}
