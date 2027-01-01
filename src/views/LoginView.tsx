import React, { useState } from 'react';
import { Eye, EyeSlash, Lock } from '@phosphor-icons/react';
import {
  getDesktopAuthHeaders,
  resolveApiUrl,
  setDesktopSessionToken,
} from '../lib/apiClient';
import {
  LEGACY_CLOUD_EMAIL_FALLBACKS,
  normalizeOperatorRole,
  OperatorRole,
  resolveLoginEmail,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { getRuntimeLabel, isTauriDesktop } from '../utils/updater';
import { CURRENT_APP_VERSION } from '../utils/versionEnforcer';

interface LoginViewProps {
  isCloudMode: boolean;
  onSuccess: (role: OperatorRole, email?: string) => void;
}

const REMEMBER_KEY = 'umair_autos_remembered_user';

export const LoginView: React.FC<LoginViewProps> = ({ isCloudMode, onSuccess }) => {
  const authenticateLocalProfile = useErpStore((s) => s.authenticateLocalProfile);
  const shopName = useErpStore((s) => s.shopSettings.shopName);
  const shopAddress = useErpStore((s) => s.shopSettings.address);

  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(REMEMBER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_KEY));
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolveRoleFromIdentifier = (raw: string): OperatorRole => {
    const clean = raw.trim().toLowerCase();
    if (
      clean === 'admin' ||
      clean === 'admin1' ||
      clean === 'owner' ||
      clean === 'admin@umairautos.pk' ||
      clean === 'admin1@umairautos.pk'
    ) {
      return 'admin1';
    }
    if (
      clean === 'admin2' ||
      clean === 'admin_2' ||
      clean === 'coadmin' ||
      clean === 'partner' ||
      clean === 'admin2@umairautos.pk'
    ) {
      return 'admin2';
    }
    if (
      clean === 'accountant' ||
      clean === 'accounts' ||
      clean === 'khata' ||
      clean === 'accountant@umairautos.pk'
    ) {
      return 'accountant';
    }
    return 'counter';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = username.trim();
    if (!trimmed || !password) {
      setError('Enter your username or email and password.');
      return;
    }
    setBusy(true);
    try {
      try {
        if (rememberMe) localStorage.setItem(REMEMBER_KEY, trimmed);
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        // ignore storage restrictions
      }

      if (isCloudMode) {
        const email = resolveLoginEmail(trimmed);
        let res = await fetch(resolveApiUrl('/api/auth/sign-in/email'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email, password, rememberMe }),
        });
        const fallbackEmail = LEGACY_CLOUD_EMAIL_FALLBACKS[email];
        if (res.status === 401 && fallbackEmail) {
          res = await fetch(resolveApiUrl('/api/auth/sign-in/email'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email: fallbackEmail, password, rememberMe }),
          });
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { message?: string } | null;
          setError(data?.message || 'Invalid username/email or password.');
          return;
        }
        const loginJson = (await res.json().catch(() => null)) as {
          token?: string;
          user?: { email?: string; role?: string; name?: string };
        } | null;
        if (isTauriDesktop()) {
          const token = res.headers.get('set-auth-token') || loginJson?.token || null;
          await setDesktopSessionToken(token, rememberMe);
        }
        const sessHeaders = await getDesktopAuthHeaders();
        const sessRes = await fetch(resolveApiUrl('/api/auth/get-session'), {
          cache: 'no-store',
          credentials: 'include',
          headers: sessHeaders,
        });
        const sessJson = (await sessRes.json().catch(() => null)) as {
          user?: { email?: string; role?: string; name?: string };
        } | null;
        if (!sessRes.ok || !sessJson?.user?.email) {
          if (isTauriDesktop()) await setDesktopSessionToken(null, false);
          setError(
            'Sign-in succeeded, but session verification failed. Please retry or check your connection.'
          );
          return;
        }
        const role = normalizeOperatorRole(sessJson.user.role ?? resolveRoleFromIdentifier(trimmed));
        useErpStore.setState({
          operatorRole: role,
          operatorName: sessJson.user.name || trimmed,
          authenticatedLocally: true,
        });
        onSuccess(role, sessJson.user.email);
        return;
      }

      const role = resolveRoleFromIdentifier(trimmed);
      const localRes = await authenticateLocalProfile(role, password, trimmed);
      if (!localRes.ok) {
        setError(localRes.error);
        return;
      }
      onSuccess(role);
    } catch {
      setError('Unable to sign in right now. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div
        className="w-full max-w-sm cadra-card p-6 sm:p-7 space-y-5 shadow-[var(--shadow-dock)]"
        style={{ borderTop: '4px solid var(--brand-crimson)' }}
      >
        <div className="text-center space-y-2">
          <img
            src="/brand/umair-autos-logo.png"
            alt={shopName}
            width={185}
            height={28}
            className="h-7 w-auto mx-auto object-contain"
          />
          <div>
            <h1 className="text-[19px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
              Sign in to {shopName}
            </h1>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{shopAddress}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="block text-[12px] font-semibold text-[var(--text-secondary)]"
            >
              Username or Email
            </label>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username or email"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] focus:border-[var(--brand-navy)] text-[13.5px] text-[var(--text-primary)] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-[12px] font-semibold text-[var(--text-secondary)]"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] focus:border-[var(--brand-navy)] text-[13.5px] text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPassword ? <EyeSlash size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="rounded border-[var(--border-strong)]"
            />
            <span>Remember me on this device</span>
          </label>

          {error && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/30 text-[12px] font-medium text-[var(--accent-coral)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--brand-navy)] hover:bg-[var(--brand-navy-mid)] text-white text-[13.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <Lock size={15} weight="bold" />
            <span>{busy ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>

        <div className="pt-2 border-t border-[var(--border-subtle)] text-center text-[11px] text-[var(--text-muted)]">
          {shopName} ERP · <span className="font-mono font-semibold">v{CURRENT_APP_VERSION}</span> · {getRuntimeLabel()}
        </div>
      </div>
    </div>
  );
};
