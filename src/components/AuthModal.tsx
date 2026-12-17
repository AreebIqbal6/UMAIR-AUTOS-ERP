import React, { useRef, useState } from 'react';
import { LockKey, SignOut, UserCheck, X } from '@phosphor-icons/react';
import {
  OPERATOR_ROLES,
  OperatorRole,
  PROFILE_CLOUD_EMAILS,
  ROLE_LABELS,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { broadcastSecurityEvent } from '../utils/authSecurity';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  cloudConnected: boolean;
  sessionEmail: string | null;
  onAuthUpdated: () => void;
  onShowToast: (msg: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  cloudConnected,
  sessionEmail,
  onAuthUpdated,
  onShowToast,
}) => {
  const {
    operatorRole,
    deviceName,
    authenticatedLocally,
    authenticateLocalProfile,
    signOutLocalProfile,
  } = useErpStore();

  const [selectedProfile, setSelectedProfile] = useState<OperatorRole>(operatorRole);
  const [email, setEmail] = useState(PROFILE_CLOUD_EMAILS[operatorRole]);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (cloudConnected && email.trim()) {
        const res = await fetch('/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Name': deviceName,
          },
          credentials: 'include',
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
        if (!res.ok) {
          onShowToast(json.message || json.error || 'Cloud sign-in failed');
          return;
        }
        useErpStore.setState({ operatorRole: selectedProfile, authenticatedLocally: true });
        onAuthUpdated();
        onShowToast(`Signed in on ${deviceName}`);
        setPassword('');
        onClose();
        return;
      }

      const localRes = await authenticateLocalProfile(selectedProfile, password);
      if (localRes.ok) {
        onShowToast(localRes.message);
        setPassword('');
        onClose();
      } else {
        onShowToast(localRes.error);
      }
    } catch {
      onShowToast('Network error contacting authentication service');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      if (cloudConnected && sessionEmail) {
        await fetch('/api/auth/sign-out', {
          method: 'POST',
          credentials: 'include',
        });
        onAuthUpdated();
      }
      signOutLocalProfile();
      broadcastSecurityEvent({
        type: 'SESSION_REVOKED',
        reason: `Signed out from ${deviceName}`,
        ts: Date.now(),
      });
      onShowToast('Signed out across active tabs');
      onClose();
    } catch {
      onShowToast('Sign-out failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Operator Profile Login"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md cadra-card p-6 space-y-4 animate-[modalIn_180ms_ease-out]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="inline-flex items-center gap-2 text-[14.5px] font-bold text-[var(--text-primary)]">
            <LockKey size={17} className="text-[var(--brand-crimson)]" />
            <span>Operator Login &amp; Profile Switch</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close session dialog"
            className="w-7 h-7 rounded-full bg-[var(--bg-surface-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={14} weight="bold" />
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Mode</span>
            <strong className="text-[var(--text-primary)]">
              {cloudConnected ? 'Neon Postgres + Better Auth' : 'Local Counter Vault'}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Active Terminal</span>
            <strong className="text-[var(--brand-navy)] dark:text-white">{deviceName}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Current Profile</span>
            <strong>{ROLE_LABELS[operatorRole]}</strong>
          </div>
        </div>

        {sessionEmail ? (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald)]/30 flex items-center gap-2.5 text-[12px]">
              <UserCheck size={18} weight="fill" className="text-[var(--accent-emerald)] shrink-0" />
              <div>
                <div className="font-semibold text-[var(--text-primary)]">Authenticated Cloud Operator</div>
                <div className="text-[11px] text-[var(--text-secondary)]">{sessionEmail}</div>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleSignOut}
              className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer btn-press"
            >
              <SignOut size={15} />
              <span>Sign Out All Tabs</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3 text-[12px]">
            <div>
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Select Profile
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {OPERATOR_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setSelectedProfile(r);
                      setEmail(PROFILE_CLOUD_EMAILS[r]);
                    }}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold cursor-pointer border transition-colors ${
                      selectedProfile === r
                        ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                        : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>

            {cloudConnected && (
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Cloud Email (optional for local profile switch)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            )}

            <input
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter Profile Password"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer btn-press"
              >
                {busy ? 'Verifying...' : `Sign In as ${ROLE_LABELS[selectedProfile]}`}
              </button>
              {authenticatedLocally && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-4 py-2.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Lock
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
