import { Component, ErrorInfo, ReactNode } from 'react';
import { getKarachiTodayIso } from '../utils/date';
import { triggerBlobDownload } from '../utils/exportSafe';
import { captureClientError } from '../utils/telemetry';
import { checkForAppUpdate } from '../utils/updater';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  updateStatus: string | null;
  checkingUpdate: boolean;
}

const CHUNK_RETRY_KEY = 'umair_eb_chunk_retry_at';
const CACHE_RETRY_KEY = 'umair_eb_cache_retry_at';

function isChunkOrStaleBundleError(error: Error | null): boolean {
  const msg = `${error?.name ?? ''} ${error?.message ?? ''}`.toLowerCase();
  return (
    msg.includes('chunkloaderror') ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('unable to preload css')
  );
}

function isStaleCacheRenderError(error: Error | null): boolean {
  const msg = `${error?.name ?? ''} ${error?.message ?? ''}`.toLowerCase();
  return (
    msg.includes('tolocalestring') ||
    msg.includes('cannot read properties of undefined') ||
    msg.includes('cannot read properties of null')
  );
}

async function clearVaultCacheOnly(): Promise<void> {
  try {
    const { idbDel, ERP_VAULT_STORAGE_KEY, LEGACY_VAULT_STORAGE_KEY } = await import(
      '../utils/idbStorage'
    );
    await idbDel(ERP_VAULT_STORAGE_KEY);
    await idbDel(LEGACY_VAULT_STORAGE_KEY);
  } catch {
    // ignore delete error
  }
}

async function clearServiceWorkerAndCaches(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore browser cache API errors
  }
}

function hardReloadFresh(): void {
  const sep = window.location.search ? '&' : '?';
  window.location.replace(
    `${window.location.pathname}${window.location.search}${sep}force_update=${Date.now()}${window.location.hash}`
  );
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    updateStatus: null,
    checkingUpdate: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    captureClientError('boundary', error);
    if (isChunkOrStaleBundleError(error)) {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RETRY_KEY) || '0');
        const now = Date.now();
        if (!last || now - last > 30_000) {
          sessionStorage.setItem(CHUNK_RETRY_KEY, String(now));
          void clearServiceWorkerAndCaches().finally(hardReloadFresh);
          return;
        }
      } catch {
        // fall through to recovery card
      }
    }
    if (isStaleCacheRenderError(error)) {
      try {
        const last = Number(sessionStorage.getItem(CACHE_RETRY_KEY) || '0');
        const now = Date.now();
        if (!last || now - last > 30_000) {
          sessionStorage.setItem(CACHE_RETRY_KEY, String(now));
          void Promise.allSettled([clearServiceWorkerAndCaches(), clearVaultCacheOnly()]).finally(
            hardReloadFresh
          );
          return;
        }
      } catch {
        // fall through to recovery card
      }
    }
    if (import.meta.env.DEV) {
      console.error('Unhandled ERP runtime error:', error, errorInfo);
    }
  }

  private handleCheckForUpdate = async () => {
    this.setState({ checkingUpdate: true, updateStatus: 'Checking for update...' });
    try {
      const update = await checkForAppUpdate();
      if (!update) {
        this.setState({
          checkingUpdate: false,
          updateStatus: 'You are on the latest version. Try Reload Workspace or Reset Local Cache.',
        });
        return;
      }
      this.setState({
        updateStatus: `Installing v${update.update.availableVersion}...`,
      });
      await update.install((progress) => {
        this.setState({
          updateStatus:
            progress.phase === 'installing'
              ? 'Installing update...'
              : progress.phase === 'restarting'
                ? 'Restarting app...'
                : `Downloading v${update.update.availableVersion} (${progress.percent}%)...`,
        });
      });
    } catch {
      this.setState({
        checkingUpdate: false,
        updateStatus: 'Could not reach update server right now. Check internet and try again.',
      });
    }
  };

  private handleReloadClean = async () => {
    await clearServiceWorkerAndCaches();
    hardReloadFresh();
  };

  private handleEmergencyBackup = async () => {
    try {
      const { idbGet, ERP_VAULT_STORAGE_KEY } = await import('../utils/idbStorage');
      const vault = await idbGet<unknown>(ERP_VAULT_STORAGE_KEY, null);
      const payload = JSON.stringify(
        {
          system: 'Umair Autos Emergency Recovery Export',
          exportedAt: new Date().toISOString(),
          vault,
        },
        null,
        2
      );
      triggerBlobDownload(
        new Blob([payload], { type: 'application/json;charset=utf-8' }),
        `Umair-Autos-Emergency-Recovery-${getKarachiTodayIso()}.json`
      );
    } catch {
      // ignore emergency export error
    }
  };

  private handleResetCacheAndReload = async () => {
    await clearServiceWorkerAndCaches();
    try {
      const { idbDel, ERP_VAULT_STORAGE_KEY, LEGACY_VAULT_STORAGE_KEY } = await import(
        '../utils/idbStorage'
      );
      await idbDel(ERP_VAULT_STORAGE_KEY);
      await idbDel(LEGACY_VAULT_STORAGE_KEY);
    } catch {
      // ignore delete error
    }
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-[var(--bg-canvas)] p-6">
          <div className="max-w-md w-full cadra-card p-6 text-center space-y-3">
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Shop Workspace Recovery Needed
            </h1>
            <p className="text-[13px] text-[var(--text-secondary)]">
              A temporary display error interrupted the screen. Your local data has not been erased — reload or export a recovery copy below.
            </p>
            {this.state.error?.message && (
              <details className="text-left text-[11px] text-[var(--text-muted)] bg-[var(--bg-surface-subtle)] p-2.5 rounded-xl border border-[var(--border-subtle)]">
                <summary className="cursor-pointer font-medium">Technical details</summary>
                <div className="mt-1 break-words font-mono">{this.state.error.message}</div>
              </details>
            )}
            {this.state.updateStatus && (
              <p className="text-[11.5px] font-medium text-[var(--brand-gold)]">
                {this.state.updateStatus}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void this.handleReloadClean()}
                className="px-4 py-2 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12.5px] font-medium cursor-pointer btn-press"
              >
                Reload Workspace
              </button>
              <button
                type="button"
                disabled={this.state.checkingUpdate}
                onClick={() => void this.handleCheckForUpdate()}
                className="px-4 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[12px] font-medium cursor-pointer btn-press disabled:opacity-60"
              >
                {this.state.checkingUpdate ? 'Checking...' : 'Check for Update'}
              </button>
              <button
                type="button"
                onClick={() => void this.handleEmergencyBackup()}
                className="px-4 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[12px] font-medium cursor-pointer btn-press"
              >
                Download Recovery JSON
              </button>
              <button
                type="button"
                onClick={() => void this.handleResetCacheAndReload()}
                className="px-3.5 py-2 rounded-full text-[11.5px] text-[var(--accent-coral)] hover:bg-[var(--accent-coral-soft)] font-medium cursor-pointer"
              >
                Reset Local Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
