import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, DownloadSimple, X } from '@phosphor-icons/react';
import {
  type AvailableAppUpdate,
  checkForAppUpdate,
  executeDirectHardReload,
  hasAttemptedAutoReloadFor,
  isTauriDesktop,
  triggerSafeWebHardReload,
  type UpdateDownloadProgress,
} from '../utils/updater';

const FOCUS_CHECK_DEBOUNCE_MS = 60_000;

/**
 * Dual-layer OTA & native self-installing updater.
 * - Desktop (Tauri v2): verifies Ed25519 signature via GitHub Releases latest.json,
 *   downloads with live progress, installs passively, and relaunches automatically.
 * - Web / PWA: polls /version.json and performs cache-busting reload with a
 *   1-attempt sessionStorage guard to avoid reload loops.
 */
export const VersionGate: React.FC = () => {
  const [available, setAvailable] = useState<AvailableAppUpdate | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastCheckRef = useRef<number>(0);
  const checkingRef = useRef<boolean>(false);
  const autoTriggeredRef = useRef<string | null>(null);

  const runInstall = useCallback(async (target: AvailableAppUpdate) => {
    setInstalling(true);
    setError(null);
    setProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: null,
      phase: target.update.mode === 'desktop' ? 'downloading' : 'restarting',
    });
    try {
      await target.install((p) => setProgress(p));
    } catch (err) {
      setInstalling(false);
      setProgress(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Update could not complete right now. Please try again.'
      );
    }
  }, []);

  const performCheck = useCallback(
    async (force = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (checkingRef.current) return;
      const now = Date.now();
      if (!force && now - lastCheckRef.current < FOCUS_CHECK_DEBOUNCE_MS) return;

      checkingRef.current = true;
      lastCheckRef.current = now;
      try {
        const result = await checkForAppUpdate();
        if (!result) {
          setAvailable(null);
          return;
        }
        setAvailable(result);

        // Mandatory updates self-install automatically (with loop guard on web).
        if (result.update.mandatory && autoTriggeredRef.current !== result.update.availableVersion) {
          if (result.update.mode === 'desktop') {
            autoTriggeredRef.current = result.update.availableVersion;
            void runInstall(result);
          } else if (!hasAttemptedAutoReloadFor(result.update.availableVersion)) {
            autoTriggeredRef.current = result.update.availableVersion;
            void triggerSafeWebHardReload(result.update.availableVersion);
          }
        }
      } catch {
        // silent background check — never interrupt billing
      } finally {
        checkingRef.current = false;
      }
    },
    [runInstall]
  );

  useEffect(() => {
    const desktop = isTauriDesktop();
    const initTimer = window.setTimeout(() => {
      void performCheck(true);
    }, 3_000);

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void performCheck(false);
      }
    };

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    const interval = window.setInterval(
      () => void performCheck(true),
      desktop ? 30 * 60_000 : 120_000
    );

    return () => {
      window.clearTimeout(initTimer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.clearInterval(interval);
    };
  }, [performCheck]);

  if (!available) return null;
  const { update } = available;
  if (!update.mandatory && dismissedVersion === update.availableVersion && !installing) {
    return null;
  }

  const phaseLabel =
    progress?.phase === 'installing'
      ? 'Installing update...'
      : progress?.phase === 'restarting'
        ? 'Restarting app...'
        : progress?.totalBytes
          ? `Downloading update (${progress.percent}%)...`
          : 'Downloading update...';

  // Mandatory full-screen blocking modal (Desktop & Web)
  if (update.mandatory) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ota-mandatory-title"
        className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[3px] no-print"
      >
        <div className="w-full max-w-md cadra-card p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-[var(--brand-navy)] text-white">
            <ArrowsClockwise size={24} weight="bold" className={installing ? 'animate-spin' : ''} />
          </div>
          <div className="space-y-1">
            <h2 id="ota-mandatory-title" className="text-[17px] font-bold text-[var(--text-primary)]">
              Updating to v{update.availableVersion}
            </h2>
            <p className="text-[12.5px] text-[var(--text-muted)]">
              Current version: v{update.currentVersion}. Your shop bills, khata, and stock stay completely safe.
            </p>
          </div>

          {update.releaseNotes && (
            <div className="text-left text-[12px] text-[var(--text-secondary)] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] rounded-xl p-3 max-h-36 overflow-y-auto whitespace-pre-wrap">
              {update.releaseNotes}
            </div>
          )}

          {installing && (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                <div
                  className="h-full bg-[var(--brand-navy)] transition-all duration-200"
                  style={{ width: `${Math.max(progress?.percent ?? 8, 8)}%` }}
                />
              </div>
              <p className="text-[11.5px] font-semibold text-[var(--text-secondary)]">{phaseLabel}</p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-[12px] text-[var(--accent-coral)] bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/30 rounded-xl px-3 py-2"
            >
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={installing}
            onClick={() => void runInstall(available)}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--brand-navy)] text-white text-[13px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <DownloadSimple size={16} weight="bold" />
            <span>{installing ? phaseLabel : `Install v${update.availableVersion} & Restart`}</span>
          </button>

          {update.mode === 'web' && (
            <button
              type="button"
              onClick={executeDirectHardReload}
              className="text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
            >
              Force Hard Reset &amp; Bypass Cache
            </button>
          )}
        </div>
      </div>
    );
  }

  // Optional update banner (Desktop rich card / Web compact pill)
  if (update.mode === 'desktop') {
    return (
      <div className="fixed bottom-4 right-4 z-[90] w-[340px] max-w-[calc(100vw-2rem)] cadra-card p-4 shadow-[var(--shadow-dock)] space-y-3 no-print">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[13px] font-bold text-[var(--text-primary)]">
              Update Available · v{update.availableVersion}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Installed: v{update.currentVersion} → v{update.availableVersion}
            </div>
          </div>
          {!installing && (
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={() => setDismissedVersion(update.availableVersion)}
              className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {update.releaseNotes && (
          <p className="text-[11.5px] text-[var(--text-secondary)] line-clamp-3 whitespace-pre-wrap">
            {update.releaseNotes}
          </p>
        )}

        {installing && (
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--brand-navy)] transition-all duration-200"
                style={{ width: `${Math.max(progress?.percent ?? 10, 10)}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{phaseLabel}</div>
          </div>
        )}

        {error && (
          <div className="text-[11px] text-[var(--accent-coral)]">{error}</div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={installing}
            onClick={() => void runInstall(available)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <ArrowsClockwise size={14} weight="bold" className={installing ? 'animate-spin' : ''} />
            <span>{installing ? phaseLabel : 'Install & Restart'}</span>
          </button>
          {!installing && (
            <button
              type="button"
              onClick={() => setDismissedVersion(update.availableVersion)}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
            >
              Later
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 no-print">
      <button
        type="button"
        onClick={() => void runInstall(available)}
        disabled={installing}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold shadow-[var(--shadow-dock)] border border-white/15 cursor-pointer btn-press disabled:opacity-70"
      >
        <ArrowsClockwise size={14} weight="bold" className={installing ? 'animate-spin' : ''} />
        <span>
          {installing
            ? 'Updating workspace...'
            : `Umair Autos ERP v${update.availableVersion} Ready — Tap to Update`}
        </span>
      </button>
    </div>
  );
};
