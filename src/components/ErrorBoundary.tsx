import { Component, ErrorInfo, ReactNode } from 'react';
import { getKarachiTodayIso } from '../utils/date';
import { triggerBlobDownload } from '../utils/exportSafe';
import { captureClientError } from '../utils/telemetry';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    captureClientError('boundary', error);
    if (import.meta.env.DEV) {
      console.error('Unhandled ERP runtime error:', error, errorInfo);
    }
  }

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
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12.5px] font-medium cursor-pointer btn-press"
              >
                Reload Workspace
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
