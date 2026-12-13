import React, { useRef, useState } from 'react';
import { LockKey, SignOut, UserCheck, X } from '@phosphor-icons/react';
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
  const { operatorRole, deviceName } = useErpStore();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloudConnected) {
      onShowToast('Cloud Auth requires Neon Postgres (DATABASE_URL). Currently in local IndexedDB mode.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = mode === 'signin' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email';
      const payload =
        mode === 'signin'
          ? { email: email.trim(), password }
          : { name: name.trim() || 'Operator', email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Name': deviceName,
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        onShowToast(json.message || json.error || 'Authentication failed');
        return;
      }
      onAuthUpdated();
      onShowToast(mode === 'signin' ? `Signed in on ${deviceName}` : `Account created for ${email}`);
      onClose();
    } catch {
      onShowToast('Network error contacting authentication service');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'include',
      });
      broadcastSecurityEvent({
        type: 'SESSION_REVOKED',
        reason: `Signed out from ${deviceName}`,
        ts: Date.now(),
      });
      onAuthUpdated();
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
      aria-label="Operator Cloud Session"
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
            <span>Operator Cloud Session &amp; Terminal</span>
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
            <span className="text-[var(--text-muted)]">Backend Status</span>
            <strong className="text-[var(--text-primary)]">
              {cloudConnected ? 'Neon Postgres + Better Auth' : 'Standalone Local Vault'}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Active Terminal</span>
            <strong className="text-[var(--brand-navy)] dark:text-white">{deviceName}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Role Profile</span>
            <strong className="uppercase">{operatorRole.replace('_', ' ')}</strong>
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
            <div className="flex gap-1 p-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`flex-1 py-1.5 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                    mode === m
                      ? 'bg-[var(--brand-navy)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {m === 'signin' ? 'Sign In' : 'Register Operator'}
                </button>
              ))}
            </div>

            {mode === 'signup' && (
              <>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Operator Full Name"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
                <div className="text-[11px] text-[var(--text-muted)]">
                  New staff accounts default to Billing Clerk and require Admin provisioning or{' '}
                  <code className="font-mono">ALLOW_PUBLIC_SIGNUP=true</code>.
                </div>
              </>
            )}
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sheikh_umair1993@hotmail.com"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 8 characters)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
            <button
              type="submit"
              disabled={busy || !cloudConnected}
              className="w-full py-2.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer btn-press"
            >
              {busy
                ? 'Signing in...'
                : !cloudConnected
                  ? 'Local Offline Mode (No Password Needed)'
                  : mode === 'signin'
                    ? 'Sign In to Umair Autos Cloud'
                    : 'Create Staff Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
