import pkg from '../../package.json';

export const CURRENT_APP_VERSION = pkg.version;

export interface RemoteVersionInfo {
  latestVersion: string;
  minRequiredVersion: string;
  releaseNotes: string;
  updatedAt: string;
  downloadUrl?: string;
}

export function compareVersions(vA: string, vB: string): number {
  if (!vA || !vB) return 0;
  const cleanA = vA.replace(/^[vV]/, '').trim();
  const cleanB = vB.replace(/^[vV]/, '').trim();
  if (cleanA === cleanB) return 0;

  const partsA = cleanA.split(/[-.+]/).map((p) => parseInt(p, 10) || 0);
  const partsB = cleanB.split(/[-.+]/).map((p) => parseInt(p, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < maxLen; i++) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

export function isVersionOutdated(
  clientVersion = CURRENT_APP_VERSION,
  minRequiredVersion?: string
): boolean {
  if (!minRequiredVersion) return false;
  return compareVersions(clientVersion, minRequiredVersion) < 0;
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

function normalizeRemoteVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/^[vV]/, '').trim();
  return SEMVER_PATTERN.test(trimmed) ? trimmed : null;
}

const MIN_REQUIRED_CACHE_KEY = 'umair_autos_min_required_version';

export async function fetchRemoteVersionInfo(baseUrl = ''): Promise<RemoteVersionInfo> {
  let highestLatest = CURRENT_APP_VERSION;
  let highestRequired = CURRENT_APP_VERSION;
  try {
    const cached = localStorage.getItem(MIN_REQUIRED_CACHE_KEY);
    if (cached && compareVersions(cached, highestRequired) > 0) {
      highestRequired = cached;
    }
  } catch {
    // ignore storage errors
  }
  let releaseNotes = '';
  let updatedAt = '';
  let downloadUrl: string | undefined;

  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${cleanBase}/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType || contentType.includes('json')) {
        const data = (await res.json()) as {
          version?: unknown;
          minRequiredVersion?: unknown;
          releaseNotes?: unknown;
          updatedAt?: unknown;
          downloadUrl?: unknown;
        };
        const parsedLatest = normalizeRemoteVersion(data.version);
        const parsedMin = normalizeRemoteVersion(data.minRequiredVersion);
        if (parsedLatest && compareVersions(parsedLatest, highestLatest) > 0) {
          highestLatest = parsedLatest;
        }
        if (parsedMin && compareVersions(parsedMin, highestRequired) > 0) {
          highestRequired = parsedMin;
        }
        if (typeof data.releaseNotes === 'string') {
          releaseNotes = data.releaseNotes.trim().slice(0, 1200);
        }
        if (typeof data.updatedAt === 'string') {
          updatedAt = data.updatedAt;
        }
        if (typeof data.downloadUrl === 'string' && data.downloadUrl.startsWith('https://')) {
          downloadUrl = data.downloadUrl;
        }
      }
    }
  } catch {
    // offline or transient failure — never break counter billing
  }

  try {
    localStorage.setItem(MIN_REQUIRED_CACHE_KEY, highestRequired);
  } catch {
    // ignore storage errors
  }

  return {
    latestVersion: highestLatest,
    minRequiredVersion: highestRequired,
    releaseNotes,
    updatedAt,
    downloadUrl,
  };
}
